// Persistent X11 desktop capture with MIT-SHM, XDamage metadata, native X11 queries,
// precomputed RGB conversion, lossless PNG, fast libjpeg-turbo encoding, scaled thumbnails,
// and native XTest input (keys, clicks, aimed scrolls, ASCII typing).
#include <X11/Xatom.h>
#include <X11/Xlib.h>
#include <X11/XKBlib.h>
#include <X11/Xutil.h>
#include <X11/extensions/XShm.h>
#include <X11/extensions/Xdamage.h>
#include <X11/extensions/Xfixes.h>
#include <X11/extensions/XTest.h>
#include <stdio.h>
#include <jpeglib.h>
#include <png.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ipc.h>
#include <poll.h>
#include <unistd.h>
#include <setjmp.h>
#include <sys/shm.h>

typedef struct {
  unsigned long mask;
  unsigned int shift;
  unsigned long max_val;
  unsigned char lut[256];
  int use_lut;
} ChannelSpec;

typedef struct {
  Display *display;
  Window root;
  XImage *image;
  XShmSegmentInfo shminfo;
  unsigned char *rgb;
  size_t rgb_size;
  unsigned char *thumb_rgb;
  size_t thumb_rgb_capacity;
  unsigned char *png;
  size_t png_size;
  size_t png_capacity;
  unsigned char *jpeg;
  size_t jpeg_size;
  int width;
  int height;
  Damage damage;
  int damage_supported;
  Atom atom_net_active_window;
  Atom atom_net_wm_name;
  Atom atom_utf8_string;
  ChannelSpec red;
  ChannelSpec green;
  ChannelSpec blue;
  int fast_bgrx32;
} XCapture;

static void init_channel_spec(ChannelSpec *spec, unsigned long mask) {
  memset(spec, 0, sizeof(*spec));
  spec->mask = mask;
  if (!mask) return;
  unsigned int shift = 0;
  while (((mask >> shift) & 1UL) == 0UL) shift++;
  spec->shift = shift;
  spec->max_val = mask >> shift;
  if (spec->max_val <= 255UL) {
    spec->use_lut = 1;
    for (unsigned long i = 0; i <= spec->max_val; i++) {
      spec->lut[i] = (unsigned char)((i * 255UL + spec->max_val / 2UL) / spec->max_val);
    }
  }
}

static inline unsigned char apply_channel(unsigned long pixel, const ChannelSpec *spec) {
  if (!spec->mask) return 0;
  unsigned long raw = (pixel & spec->mask) >> spec->shift;
  if (spec->use_lut) return spec->lut[raw & 0xFFUL];
  return (unsigned char)((raw * 255UL + spec->max_val / 2UL) / spec->max_val);
}

static void png_write(png_structp png, png_bytep data, png_size_t length) {
  XCapture *capture = png_get_io_ptr(png);
  if (length > SIZE_MAX - capture->png_size) png_error(png, "PNG output exceeds address space");
  const size_t needed = capture->png_size + length;
  if (needed > capture->png_capacity) {
    size_t capacity = capture->png_capacity ? capture->png_capacity : 65536;
    while (capacity < needed) capacity *= 2;
    unsigned char *output = realloc(capture->png, capacity);
    if (!output) png_error(png, "PNG allocation failed");
    capture->png = output;
    capture->png_capacity = capacity;
  }
  memcpy(capture->png + capture->png_size, data, length);
  capture->png_size += length;
}

static void png_flush(png_structp png) { (void)png; }

static unsigned long extract_pixel(const XImage *image, int x, int y) {
  const unsigned char *source = (const unsigned char *)image->data +
      (size_t)y * image->bytes_per_line + (size_t)x * (image->bits_per_pixel / 8);
  unsigned long pixel = 0;
  const int bytes = image->bits_per_pixel / 8;
  if (image->byte_order == LSBFirst) {
    for (int index = bytes - 1; index >= 0; index--) pixel = (pixel << 8) | source[index];
  } else {
    for (int index = 0; index < bytes; index++) pixel = (pixel << 8) | source[index];
  }
  return pixel;
}

static __thread sigjmp_buf xio_jmp;
static __thread int xio_jmp_active = 0;

static int xio_error_handler(Display *display) {
  (void)display;
  if (xio_jmp_active) {
    xio_jmp_active = 0;
    siglongjmp(xio_jmp, 1);
  }
  return 0;
}

static int x_error_ignore(Display *display, XErrorEvent *event) {
  (void)display;
  (void)event;
  return 0;
}

static int display_alive(Display *display) {
  if (!display) return 0;
  struct pollfd pfd = {.fd = XConnectionNumber(display), .events = POLLIN};
  if (poll(&pfd, 1, 0) < 0) return 0;
  return (pfd.revents & (POLLHUP | POLLERR | POLLNVAL)) == 0;
}

static void close_display(Display *display, int alive) {
  if (!display) return;
  if (!alive) {
    const int fd = XConnectionNumber(display);
    if (fd >= 0) close(fd);
    return;
  }
  XSetIOErrorHandler(xio_error_handler);
  if (sigsetjmp(xio_jmp, 1) == 0) {
    xio_jmp_active = 1;
    XCloseDisplay(display);
    xio_jmp_active = 0;
  } else {
    xio_jmp_active = 0;
    const int fd = XConnectionNumber(display);
    if (fd >= 0) close(fd);
  }
}

static void release_image(XCapture *capture, int detach_server) {
  if (!capture || !capture->image) return;
  if (detach_server && capture->display) XShmDetach(capture->display, &capture->shminfo);
  XDestroyImage(capture->image);
  shmdt(capture->shminfo.shmaddr);
  capture->image = NULL;
}

static int allocate_image(XCapture *capture, int width, int height) {
  release_image(capture, 1);
  capture->image = XShmCreateImage(capture->display, DefaultVisual(capture->display, DefaultScreen(capture->display)),
      DefaultDepth(capture->display, DefaultScreen(capture->display)), ZPixmap, NULL, &capture->shminfo, width, height);
  if (!capture->image) return -1;
  const size_t size = (size_t)capture->image->bytes_per_line * height;
  capture->shminfo.shmid = shmget(IPC_PRIVATE, size, IPC_CREAT | 0600);
  if (capture->shminfo.shmid < 0) return -1;
  capture->shminfo.shmaddr = shmat(capture->shminfo.shmid, NULL, 0);
  shmctl(capture->shminfo.shmid, IPC_RMID, NULL);
  if (capture->shminfo.shmaddr == (char *)-1) return -1;
  capture->shminfo.readOnly = False;
  capture->image->data = capture->shminfo.shmaddr;
  if (!XShmAttach(capture->display, &capture->shminfo)) return -1;
  XSync(capture->display, False);
  capture->width = width;
  capture->height = height;
  init_channel_spec(&capture->red, capture->image->red_mask);
  init_channel_spec(&capture->green, capture->image->green_mask);
  init_channel_spec(&capture->blue, capture->image->blue_mask);
  capture->fast_bgrx32 = (
      capture->image->bits_per_pixel == 32 &&
      capture->image->byte_order == LSBFirst &&
      capture->image->red_mask == 0x00FF0000UL &&
      capture->image->green_mask == 0x0000FF00UL &&
      capture->image->blue_mask == 0x000000FFUL);
  capture->rgb_size = (size_t)width * height * 3;
  capture->rgb = realloc(capture->rgb, capture->rgb_size);
  return capture->rgb ? 0 : -1;
}

static int open_capture(XCapture *capture, const char *display_name) {
  capture->display = XOpenDisplay(display_name);
  if (!capture->display || !display_alive(capture->display) || !XShmQueryExtension(capture->display)) return -1;
  capture->root = RootWindow(capture->display, DefaultScreen(capture->display));
  capture->atom_net_active_window = XInternAtom(capture->display, "_NET_ACTIVE_WINDOW", False);
  capture->atom_net_wm_name = XInternAtom(capture->display, "_NET_WM_NAME", False);
  capture->atom_utf8_string = XInternAtom(capture->display, "UTF8_STRING", False);
  int event_base, error_base;
  capture->damage_supported = XDamageQueryExtension(capture->display, &event_base, &error_base);
  if (capture->damage_supported) capture->damage = XDamageCreate(capture->display, capture->root, XDamageReportNonEmpty);
  return 0;
}

void *rakazo_xcapture_open(const char *display_name) {
  XCapture *volatile capture = calloc(1, sizeof(*capture));
  if (!capture) return NULL;
  XSetIOErrorHandler(xio_error_handler);
  if (sigsetjmp(xio_jmp, 1) != 0) {
    xio_jmp_active = 0;
    release_image(capture, 0);
    close_display(capture->display, 0);
    free(capture);
    return NULL;
  }
  xio_jmp_active = 1;
  const int failed = open_capture(capture, display_name);
  xio_jmp_active = 0;
  if (failed) {
    close_display(capture->display, display_alive(capture->display));
    free(capture);
    return NULL;
  }
  return capture;
}

int rakazo_xcapture_copy(void *context, const unsigned char **rgb, int *width, int *height) {
  XCapture *volatile capture = context;
  if (!capture || !rgb || !width || !height || !display_alive(capture->display)) return -1;
  XSetIOErrorHandler(xio_error_handler);
  if (sigsetjmp(xio_jmp, 1) != 0) {
    xio_jmp_active = 0;
    return -1;
  }
  xio_jmp_active = 1;
  XWindowAttributes attributes;
  if (!XGetWindowAttributes(capture->display, capture->root, &attributes)) {
    xio_jmp_active = 0;
    return -1;
  }
  if (!capture->image || attributes.width != capture->width || attributes.height != capture->height) {
    if (allocate_image(capture, attributes.width, attributes.height)) {
      xio_jmp_active = 0;
      return -1;
    }
  }
  if (!XShmGetImage(capture->display, capture->root, capture->image, 0, 0, AllPlanes)) {
    xio_jmp_active = 0;
    return -1;
  }
  xio_jmp_active = 0;
  const int w = capture->width;
  const int h = capture->height;
  if (capture->fast_bgrx32) {
    for (int y = 0; y < h; y++) {
      const unsigned char *src = (const unsigned char *)capture->image->data +
          (size_t)y * capture->image->bytes_per_line;
      unsigned char *dst = capture->rgb + (size_t)y * w * 3;
      for (int x = 0; x < w; x++) {
        dst[0] = src[2];
        dst[1] = src[1];
        dst[2] = src[0];
        src += 4;
        dst += 3;
      }
    }
  } else {
    for (int y = 0; y < h; y++) {
      unsigned char *dst = capture->rgb + (size_t)y * w * 3;
      for (int x = 0; x < w; x++) {
        const unsigned long pixel = extract_pixel(capture->image, x, y);
        dst[0] = apply_channel(pixel, &capture->red);
        dst[1] = apply_channel(pixel, &capture->green);
        dst[2] = apply_channel(pixel, &capture->blue);
        dst += 3;
      }
    }
  }
  *rgb = capture->rgb;
  *width = w;
  *height = h;
  return 0;
}

int rakazo_xcapture_png(void *context, const unsigned char **png_bytes, size_t *png_size,
    int *width, int *height) {
  XCapture *capture = context;
  if (!png_bytes || !png_size) return -1;
  const unsigned char *rgb = NULL;
  if (rakazo_xcapture_copy(context, &rgb, width, height)) return -1;
  png_structp png = png_create_write_struct(PNG_LIBPNG_VER_STRING, NULL, NULL, NULL);
  if (!png) return -1;
  png_infop info = png_create_info_struct(png);
  if (!info) {
    png_destroy_write_struct(&png, NULL);
    return -1;
  }
  if (setjmp(png_jmpbuf(png))) {
    png_destroy_write_struct(&png, &info);
    return -1;
  }
  capture->png_size = 0;
  png_set_write_fn(png, capture, png_write, png_flush);
  png_set_compression_level(png, 3);
  png_set_filter(png, PNG_FILTER_TYPE_BASE, PNG_FILTER_SUB | PNG_FILTER_PAETH);
  png_set_IHDR(png, info, *width, *height, 8, PNG_COLOR_TYPE_RGB,
      PNG_INTERLACE_NONE, PNG_COMPRESSION_TYPE_BASE, PNG_FILTER_TYPE_BASE);
  png_write_info(png, info);
  for (int y = 0; y < *height; y++) png_write_row(png, (png_bytep)(rgb + (size_t)y * *width * 3));
  png_write_end(png, info);
  png_destroy_write_struct(&png, &info);
  *png_bytes = capture->png;
  *png_size = capture->png_size;
  return 0;
}

typedef struct {
  struct jpeg_error_mgr pub;
  jmp_buf jmp;
} JpegErrMgr;

static void jpeg_error_exit(j_common_ptr cinfo) {
  JpegErrMgr *err = (JpegErrMgr *)cinfo->err;
  longjmp(err->jmp, 1);
}

static int encode_rgb_jpeg(XCapture *capture, const unsigned char *rgb, int width, int height,
    int quality, const unsigned char **jpeg_bytes, size_t *jpeg_size) {
  if (quality < 10) quality = 10;
  if (quality > 95) quality = 95;
  if (capture->jpeg) {
    free(capture->jpeg);
    capture->jpeg = NULL;
    capture->jpeg_size = 0;
  }
  struct jpeg_compress_struct cinfo;
  JpegErrMgr jerr;
  cinfo.err = jpeg_std_error(&jerr.pub);
  jerr.pub.error_exit = jpeg_error_exit;
  unsigned char *volatile out_buf = NULL;
  unsigned long out_size = 0;
  if (setjmp(jerr.jmp)) {
    jpeg_destroy_compress(&cinfo);
    if (out_buf) free(out_buf);
    return -1;
  }
  jpeg_create_compress(&cinfo);
  jpeg_mem_dest(&cinfo, (unsigned char **)&out_buf, &out_size);
  cinfo.image_width = (JDIMENSION)width;
  cinfo.image_height = (JDIMENSION)height;
  cinfo.input_components = 3;
  cinfo.in_color_space = JCS_RGB;
  jpeg_set_defaults(&cinfo);
  cinfo.dct_method = JDCT_FASTEST;
  jpeg_set_quality(&cinfo, quality, TRUE);
  jpeg_start_compress(&cinfo, TRUE);
  const size_t stride = (size_t)width * 3;
  while (cinfo.next_scanline < cinfo.image_height) {
    JSAMPROW row = (JSAMPROW)(rgb + (size_t)cinfo.next_scanline * stride);
    jpeg_write_scanlines(&cinfo, &row, 1);
  }
  jpeg_finish_compress(&cinfo);
  jpeg_destroy_compress(&cinfo);
  capture->jpeg = out_buf;
  capture->jpeg_size = (size_t)out_size;
  *jpeg_bytes = capture->jpeg;
  *jpeg_size = capture->jpeg_size;
  return 0;
}

int rakazo_xcapture_jpeg(void *context, int quality, const unsigned char **jpeg_bytes,
    size_t *jpeg_size, int *width, int *height) {
  XCapture *capture = context;
  if (!capture || !jpeg_bytes || !jpeg_size || !width || !height) return -1;
  const unsigned char *rgb = NULL;
  if (rakazo_xcapture_copy(context, &rgb, width, height)) return -1;
  return encode_rgb_jpeg(capture, rgb, *width, *height, quality, jpeg_bytes, jpeg_size);
}

int rakazo_xcapture_preview_jpeg(void *context, int max_width, int quality,
    const unsigned char **jpeg_bytes, size_t *jpeg_size, int *out_width, int *out_height) {
  XCapture *capture = context;
  if (!capture || !jpeg_bytes || !jpeg_size || !out_width || !out_height) return -1;
  const unsigned char *rgb = NULL;
  int src_w = 0, src_h = 0;
  if (rakazo_xcapture_copy(context, &rgb, &src_w, &src_h)) return -1;
  if (max_width <= 0 || max_width >= src_w) {
    *out_width = src_w;
    *out_height = src_h;
    return encode_rgb_jpeg(capture, rgb, src_w, src_h, quality, jpeg_bytes, jpeg_size);
  }
  int dst_w = max_width < 32 ? 32 : max_width;
  int dst_h = (int)((long long)src_h * dst_w / src_w);
  if (dst_h < 1) dst_h = 1;
  const size_t needed = (size_t)dst_w * dst_h * 3;
  if (needed > capture->thumb_rgb_capacity) {
    unsigned char *resized = realloc(capture->thumb_rgb, needed);
    if (!resized) return -1;
    capture->thumb_rgb = resized;
    capture->thumb_rgb_capacity = needed;
  }
  for (int dy = 0; dy < dst_h; dy++) {
    int sy0 = (int)((long long)dy * src_h / dst_h);
    int sy1 = (int)((long long)(dy + 1) * src_h / dst_h);
    if (sy1 <= sy0) sy1 = sy0 + 1;
    if (sy1 > src_h) sy1 = src_h;
    unsigned char *dst_row = capture->thumb_rgb + (size_t)dy * dst_w * 3;
    for (int dx = 0; dx < dst_w; dx++) {
      int sx0 = (int)((long long)dx * src_w / dst_w);
      int sx1 = (int)((long long)(dx + 1) * src_w / dst_w);
      if (sx1 <= sx0) sx1 = sx0 + 1;
      if (sx1 > src_w) sx1 = src_w;
      unsigned int r = 0, g = 0, b = 0, count = 0;
      for (int sy = sy0; sy < sy1; sy++) {
        const unsigned char *src_p = rgb + ((size_t)sy * src_w + sx0) * 3;
        for (int sx = sx0; sx < sx1; sx++) {
          r += src_p[0];
          g += src_p[1];
          b += src_p[2];
          src_p += 3;
          count++;
        }
      }
      dst_row[0] = (unsigned char)(r / count);
      dst_row[1] = (unsigned char)(g / count);
      dst_row[2] = (unsigned char)(b / count);
      dst_row += 3;
    }
  }
  *out_width = dst_w;
  *out_height = dst_h;
  return encode_rgb_jpeg(capture, capture->thumb_rgb, dst_w, dst_h, quality, jpeg_bytes, jpeg_size);
}

int rakazo_xquery_state(void *context, int *width, int *height, int *cursor_x, int *cursor_y,
    int *has_cursor, unsigned long *active_window, char *title_buf, size_t title_buf_size) {
  XCapture *volatile capture = context;
  if (!capture || !capture->display || !display_alive(capture->display)) return -1;
  if (title_buf && title_buf_size > 0) title_buf[0] = '\0';
  if (has_cursor) *has_cursor = 0;
  if (active_window) *active_window = 0;
  XSetIOErrorHandler(xio_error_handler);
  int (*prev_err)(Display *, XErrorEvent *) = XSetErrorHandler(x_error_ignore);
  if (sigsetjmp(xio_jmp, 1) != 0) {
    xio_jmp_active = 0;
    XSetErrorHandler(prev_err);
    return -1;
  }
  xio_jmp_active = 1;
  XWindowAttributes attrs;
  if (XGetWindowAttributes(capture->display, capture->root, &attrs)) {
    if (width) *width = attrs.width;
    if (height) *height = attrs.height;
  }
  Window root_ret = None, child_ret = None;
  int rx = 0, ry = 0, wx = 0, wy = 0;
  unsigned int mask_ret = 0;
  if (XQueryPointer(capture->display, capture->root, &root_ret, &child_ret,
      &rx, &ry, &wx, &wy, &mask_ret)) {
    if (cursor_x) *cursor_x = rx;
    if (cursor_y) *cursor_y = ry;
    if (has_cursor) *has_cursor = 1;
  }
  Window active = None;
  if (capture->atom_net_active_window != None) {
    Atom actual_type = None;
    int actual_format = 0;
    unsigned long nitems = 0, bytes_after = 0;
    unsigned char *prop = NULL;
    if (XGetWindowProperty(capture->display, capture->root, capture->atom_net_active_window,
        0, 1, False, XA_WINDOW, &actual_type, &actual_format, &nitems, &bytes_after, &prop) == Success
        && prop && nitems >= 1 && actual_format == 32) {
      active = *(Window *)prop;
    }
    if (prop) XFree(prop);
  }
  if (active == None) {
    int revert_to = 0;
    Window focused = None;
    XGetInputFocus(capture->display, &focused, &revert_to);
    if (focused != None && focused != PointerRoot) active = focused;
  }
  if (active != None) {
    if (active_window) *active_window = (unsigned long)active;
    if (title_buf && title_buf_size > 1) {
      int got_title = 0;
      if (capture->atom_net_wm_name != None && capture->atom_utf8_string != None) {
        Atom actual_type = None;
        int actual_format = 0;
        unsigned long nitems = 0, bytes_after = 0;
        unsigned char *prop = NULL;
        if (XGetWindowProperty(capture->display, active, capture->atom_net_wm_name,
            0, (long)((title_buf_size + 3) / 4), False, capture->atom_utf8_string,
            &actual_type, &actual_format, &nitems, &bytes_after, &prop) == Success
            && prop && nitems > 0 && actual_format == 8) {
          size_t copy_len = nitems < title_buf_size - 1 ? nitems : title_buf_size - 1;
          memcpy(title_buf, prop, copy_len);
          title_buf[copy_len] = '\0';
          got_title = 1;
        }
        if (prop) XFree(prop);
      }
      if (!got_title) {
        char *wm_name = NULL;
        if (XFetchName(capture->display, active, &wm_name) && wm_name) {
          size_t copy_len = strlen(wm_name);
          if (copy_len >= title_buf_size) copy_len = title_buf_size - 1;
          memcpy(title_buf, wm_name, copy_len);
          title_buf[copy_len] = '\0';
          XFree(wm_name);
        }
      }
    }
  }
  xio_jmp_active = 0;
  XSetErrorHandler(prev_err);
  return 0;
}

int rakazo_xcapture_damage(void *context, int *x, int *y, int *width, int *height) {
  XCapture *volatile capture = context;
  if (!capture || !capture->damage_supported || !capture->damage || !display_alive(capture->display)) return 0;
  XSetIOErrorHandler(xio_error_handler);
  if (sigsetjmp(xio_jmp, 1) != 0) {
    xio_jmp_active = 0;
    return 0;
  }
  xio_jmp_active = 1;
  XserverRegion region = XFixesCreateRegion(capture->display, NULL, 0);
  XDamageSubtract(capture->display, capture->damage, None, region);
  int count = 0;
  XRectangle *rectangles = XFixesFetchRegion(capture->display, region, &count);
  XFixesDestroyRegion(capture->display, region);
  xio_jmp_active = 0;
  if (!rectangles || count == 0) {
    if (rectangles) XFree(rectangles);
    return 0;
  }
  int left = rectangles[0].x, top = rectangles[0].y;
  int right = rectangles[0].x + rectangles[0].width, bottom = rectangles[0].y + rectangles[0].height;
  for (int index = 1; index < count; index++) {
    if (rectangles[index].x < left) left = rectangles[index].x;
    if (rectangles[index].y < top) top = rectangles[index].y;
    if (rectangles[index].x + rectangles[index].width > right) right = rectangles[index].x + rectangles[index].width;
    if (rectangles[index].y + rectangles[index].height > bottom) bottom = rectangles[index].y + rectangles[index].height;
  }
  XFree(rectangles);
  if (x) *x = left;
  if (y) *y = top;
  if (width) *width = right - left;
  if (height) *height = bottom - top;
  return 1;
}

void rakazo_xcapture_close(void *context) {
  XCapture *volatile capture = context;
  if (!capture) return;
  const int alive = display_alive(capture->display);
  XSetIOErrorHandler(xio_error_handler);
  if (alive && sigsetjmp(xio_jmp, 1) == 0) {
    xio_jmp_active = 1;
    if (capture->damage) XDamageDestroy(capture->display, capture->damage);
    release_image(capture, 1);
    xio_jmp_active = 0;
  } else {
    xio_jmp_active = 0;
    release_image(capture, 0);
  }
  free(capture->rgb);
  free(capture->thumb_rgb);
  free(capture->png);
  free(capture->jpeg);
  close_display(capture->display, alive);
  free(capture);
}

static KeySym key_symbol(const char *name) {
  if (!strcmp(name, "ctrl")) return XStringToKeysym("Control_L");
  if (!strcmp(name, "alt")) return XStringToKeysym("Alt_L");
  if (!strcmp(name, "shift")) return XStringToKeysym("Shift_L");
  if (!strcmp(name, "super")) return XStringToKeysym("Super_L");
  return XStringToKeysym(name);
}

static int type_ascii_text(Display *display, const char *text) {
  const KeyCode shift_code = XKeysymToKeycode(display, XStringToKeysym("Shift_L"));
  // First pass: validate every byte is printable ASCII (or newline/tab) and maps cleanly.
  const size_t len = strlen(text);
  if (len == 0) return 1;
  for (size_t i = 0; i < len; i++) {
    const unsigned char c = (unsigned char)text[i];
    KeySym sym;
    if (c == '\n') sym = XK_Return;
    else if (c == '\t') sym = XK_Tab;
    else if (c >= 0x20 && c <= 0x7E) sym = (KeySym)c;
    else return 0;
    const KeyCode kc = XKeysymToKeycode(display, sym);
    if (!kc) return 0;
    const KeySym base = XkbKeycodeToKeysym(display, kc, 0, 0);
    const KeySym shifted = XkbKeycodeToKeysym(display, kc, 0, 1);
    if (base != sym && (shifted != sym || !shift_code)) return 0;
  }
  // Second pass: emit keystrokes via XTest.
  for (size_t i = 0; i < len; i++) {
    const unsigned char c = (unsigned char)text[i];
    const KeySym sym = (c == '\n') ? XK_Return : (c == '\t') ? XK_Tab : (KeySym)c;
    const KeyCode kc = XKeysymToKeycode(display, sym);
    const KeySym base = XkbKeycodeToKeysym(display, kc, 0, 0);
    const int need_shift = (base != sym);
    if (need_shift) XTestFakeKeyEvent(display, shift_code, True, CurrentTime);
    XTestFakeKeyEvent(display, kc, True, CurrentTime);
    XTestFakeKeyEvent(display, kc, False, CurrentTime);
    if (need_shift) XTestFakeKeyEvent(display, shift_code, False, CurrentTime);
  }
  XFlush(display);
  return 1;
}

static int emit_wheel_clicks(Display *display, int count, unsigned int button) {
  if (count < 1 || count > 20) return 0;
  if (button < 1 || button > 7) return 0;
  for (int i = 0; i < count; i++) {
    XTestFakeButtonEvent(display, button, True, CurrentTime);
    XTestFakeButtonEvent(display, button, False, CurrentTime);
  }
  XFlush(display);
  return 1;
}

static int xinput_argv_locked(XCapture *capture, int argc, const char *const *argv);

int rakazo_xinput_argv(void *context, int argc, const char *const *argv) {
  XCapture *volatile capture = context;
  if (!capture || !capture->display) return 0;
  if (!display_alive(capture->display)) return -1;
  XSetIOErrorHandler(xio_error_handler);
  if (sigsetjmp(xio_jmp, 1) != 0) {
    xio_jmp_active = 0;
    return -1;
  }
  xio_jmp_active = 1;
  const int result = xinput_argv_locked(capture, argc, argv);
  xio_jmp_active = 0;
  return display_alive(capture->display) ? result : -1;
}

static int xinput_argv_locked(XCapture *capture, int argc, const char *const *argv) {
  if (!capture || argc < 4 || strcmp(argv[0], "env") || strncmp(argv[1], "DISPLAY=", 8) || strcmp(argv[2], "xdotool")) return 0;
  if (!XTestQueryExtension(capture->display, &(int){0}, &(int){0}, &(int){0}, &(int){0})) return -1;
  if (!strcmp(argv[3], "key") && argc == 6 && !strcmp(argv[4], "--clearmodifiers")) {
    char combo[128];
    if (strlen(argv[5]) >= sizeof(combo)) return 0;
    strcpy(combo, argv[5]);
    KeyCode keys[8]; int count = 0;
    for (char *part = strtok(combo, "+"); part; part = strtok(NULL, "+")) {
      const KeySym symbol = key_symbol(part);
      const KeyCode key = symbol == NoSymbol ? 0 : XKeysymToKeycode(capture->display, symbol);
      if (!key || XkbKeycodeToKeysym(capture->display, key, 0, 0) != symbol || count == 8) return 0;
      keys[count++] = key;
    }
    if (!count) return 0;
    for (int i = 0; i < count; i++) XTestFakeKeyEvent(capture->display, keys[i], True, CurrentTime);
    for (int i = count - 1; i >= 0; i--) XTestFakeKeyEvent(capture->display, keys[i], False, CurrentTime);
    XFlush(capture->display);
    return 1;
  }
  if (!strcmp(argv[3], "type") && argc == 7 && !strcmp(argv[4], "--clearmodifiers") && !strcmp(argv[5], "--")) {
    return type_ascii_text(capture->display, argv[6]);
  }
  if (!strcmp(argv[3], "mousemove") && argc >= 7 && !strcmp(argv[4], "--")) {
    int x = atoi(argv[5]), y = atoi(argv[6]);
    XTestFakeMotionEvent(capture->display, DefaultScreen(capture->display), x, y, CurrentTime);
    if (argc == 7) { XFlush(capture->display); return 1; }
    if (argc == 9 && (!strcmp(argv[7], "click") || !strcmp(argv[7], "mousedown"))) {
      const unsigned int button = (unsigned int)atoi(argv[8]);
      XTestFakeButtonEvent(capture->display, button, True, CurrentTime);
      if (!strcmp(argv[7], "click")) XTestFakeButtonEvent(capture->display, button, False, CurrentTime);
      XFlush(capture->display); return 1;
    }
    if (argc == 11 && !strcmp(argv[7], "click") && !strcmp(argv[8], "--repeat")) {
      return emit_wheel_clicks(capture->display, atoi(argv[9]), (unsigned int)atoi(argv[10]));
    }
  }
  if (!strcmp(argv[3], "mouseup") && argc == 5) {
    XTestFakeButtonEvent(capture->display, (unsigned int)atoi(argv[4]), False, CurrentTime);
    XFlush(capture->display); return 1;
  }
  if (!strcmp(argv[3], "click") && argc == 7 && !strcmp(argv[4], "--repeat")) {
    return emit_wheel_clicks(capture->display, atoi(argv[5]), (unsigned int)atoi(argv[6]));
  }
  if (!strcmp(argv[3], "click") && argc == 6) {
    return emit_wheel_clicks(capture->display, atoi(argv[4]), (unsigned int)atoi(argv[5]));
  }
  return 0;
}
