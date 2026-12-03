-- A 32-bit size stops at 2 GiB. A double holds byte counts exactly well past any file.
ALTER TABLE "artifacts" ALTER COLUMN "size" TYPE DOUBLE PRECISION;
