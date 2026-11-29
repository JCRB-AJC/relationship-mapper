-- CreateTable
CREATE TABLE "donation_audit_log" (
    "id" TEXT NOT NULL,
    "donation_id" TEXT NOT NULL,
    "fundraiser_id" TEXT NOT NULL,
    "office_id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "actor_type" TEXT NOT NULL,
    "actor_id" TEXT,
    "actor_email" TEXT,
    "actor_name" TEXT,
    "ip_address" TEXT,
    "changes" JSONB,
    "snapshot" JSONB,
    "amount" INTEGER,
    "qb_sync_status" TEXT,
    "payment_method" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "donation_audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "donation_audit_log_donation_id_created_at_idx" ON "donation_audit_log"("donation_id", "created_at");

-- CreateIndex
CREATE INDEX "donation_audit_log_fundraiser_id_created_at_idx" ON "donation_audit_log"("fundraiser_id", "created_at");

-- CreateIndex
CREATE INDEX "donation_audit_log_office_id_created_at_idx" ON "donation_audit_log"("office_id", "created_at");

-- CreateIndex
CREATE INDEX "donation_audit_log_created_at_idx" ON "donation_audit_log"("created_at");

