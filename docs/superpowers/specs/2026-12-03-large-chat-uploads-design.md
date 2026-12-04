# Large files in chat

Approved in chat on 2026-12-03 ("Yes, build it").

## Why

People want to drag videos (100 MB to 2 GB and more) into a chat and ask a bot to publish them.
Servers often have far more disk than the current upload path can use.

## Goals

- Drag a file of up to 10 GiB into a web or desktop chat and send it.
- A dropped connection resumes the upload.
- The bot gets the file on its computer, byte for byte.
- An upload is refused before it starts if it would leave less than 500 GiB free.

## Non-goals

- The Android app (keeps its current limit).
- Inline preview of large videos (they show as a downloadable file card).
- Raising what bots attach back, what chat apps (Telegram and others) send, or account import.
- Account export of files too large to hold in memory: they are left out with a logged warning.

## Approaches

1. Raise `MAX_UPLOAD_SIZE_MB`. Rejected: the file travels as base64 inside one JSON string and is
   held in memory, which breaks under 400 MB.
2. **Chosen:** a second, streamed path for files over the current limit. Small files are unchanged.
3. Drop folder on the server. Works today by hand, but is not drag into chat.

## Design

- **Upload:** the browser sends 16 MiB pieces to `/api/uploads`. Pieces append to a staging file
  under `DATA_DIR/uploads`. The server's staging size is the resume point.
- **Finish:** the staging file is streamed into the artifact store (sealed like other files) and
  deleted. One migration: `Artifact.size` becomes a double, because a 32-bit column stops at 2 GiB
  (found while building, after approval).
- **Space check:** `free - 2 x (this file + other unfinished uploads) >= reserve`. Two copies: the
  stored one and the bot's.
- **Bot computer:** the file is streamed in 16 MiB parts through the supervisor. A copy that is
  already there with the right size is not copied again.
- **Download:** `GET /api/artifacts/:id/content` streams the file.
- **Memory guard:** whole-file reads refuse files over 128 MiB (or the configured upload limit,
  if higher) so no other feature can take the API down with one video.

## Settings

| Variable                   | Default | Meaning                                          |
| -------------------------- | ------- | ------------------------------------------------ |
| `MAX_LARGE_UPLOAD_SIZE_MB` | 10240   | Largest streamed upload. `0` turns the path off. |
| `UPLOAD_MIN_FREE_GB`       | 500     | Free space an upload must leave.                 |

## Calls made by the builder

- Unfinished uploads are unencrypted staging files (mode 0600), removed after 24 hours. The bot's
  copy on its computer is unencrypted anyway.
- `.webm`, `.mkv` and `.avi` are added to the accepted types, since the feature is for videos.
