-- CreateTable
CREATE TABLE "SheetSource" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "contact" TEXT,
    "sheetId" TEXT NOT NULL,
    "tabs" JSONB NOT NULL,
    "inStock" BOOLEAN NOT NULL DEFAULT true,
    "skip" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "hash" TEXT,
    "checkedAt" TIMESTAMP(3),
    "changedAt" TIMESTAMP(3),
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SheetSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SheetItem" (
    "id" SERIAL NOT NULL,
    "sourceId" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "sku" TEXT,
    "name" TEXT,
    "section" TEXT,
    "gender" TEXT,
    "size" TEXT NOT NULL,
    "eu" DOUBLE PRECISION,
    "approx" BOOLEAN NOT NULL DEFAULT false,
    "price" INTEGER,
    "market" BOOLEAN NOT NULL DEFAULT false,
    "qty" INTEGER NOT NULL DEFAULT 1,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SheetItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SheetProduct" (
    "key" TEXT NOT NULL,
    "photo" TEXT,
    "photoSize" INTEGER NOT NULL DEFAULT 0,
    "retail" INTEGER,

    CONSTRAINT "SheetProduct_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "SheetSource_sheetId_key" ON "SheetSource"("sheetId");

-- CreateIndex
CREATE INDEX "SheetItem_sourceId_idx" ON "SheetItem"("sourceId");

-- CreateIndex
CREATE INDEX "SheetItem_key_idx" ON "SheetItem"("key");

-- AddForeignKey
ALTER TABLE "SheetItem" ADD CONSTRAINT "SheetItem_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "SheetSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;
