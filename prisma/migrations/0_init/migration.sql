-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "PeopleStatus" AS ENUM ('ACTIVE', 'PROSPECT', 'INACTIVE', 'DECEASED');

-- CreateTable
CREATE TABLE "office" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_siloed" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "office_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "first_name" TEXT NOT NULL,
    "last_name" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'OFFICE_ADMIN',
    "office_id" TEXT NOT NULL,

    CONSTRAINT "user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "passkey" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "credential_id" TEXT NOT NULL,
    "public_key" BYTEA NOT NULL,
    "counter" INTEGER NOT NULL DEFAULT 0,
    "transports" TEXT,
    "device_type" TEXT,
    "backed_up" BOOLEAN NOT NULL DEFAULT false,
    "name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMP(3),

    CONSTRAINT "passkey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "login_attempt" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "ip_address" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "login_attempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organization_type" (
    "id" TEXT NOT NULL,
    "type_name" TEXT NOT NULL,

    CONSTRAINT "organization_type_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organization_type_color" (
    "id" TEXT NOT NULL,
    "org_type_id" TEXT NOT NULL,
    "office_id" TEXT NOT NULL,
    "color" TEXT NOT NULL,

    CONSTRAINT "organization_type_color_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "communication_method" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "communication_method_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dietary_option" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "office_id" TEXT NOT NULL,

    CONSTRAINT "dietary_option_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "relationship_type" (
    "id" TEXT NOT NULL,
    "relationship_desc" TEXT NOT NULL,
    "notes" TEXT,
    "highlight_on_profile" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "relationship_type_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tag" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "office_id" TEXT NOT NULL,

    CONSTRAINT "tag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "people" (
    "id" TEXT NOT NULL,
    "first_name" TEXT NOT NULL,
    "middle_initial" TEXT,
    "last_name" TEXT NOT NULL,
    "prefix" TEXT,
    "greeting" TEXT,
    "listed_as" TEXT,
    "address" TEXT,
    "city" TEXT,
    "state" TEXT,
    "zip" TEXT,
    "phone_number" TEXT,
    "email_1" TEXT,
    "email_2" TEXT,
    "is_connector" BOOLEAN NOT NULL DEFAULT false,
    "status" "PeopleStatus" NOT NULL DEFAULT 'ACTIVE',
    "deceased_date" TIMESTAMP(3),
    "forwarding_email" TEXT,
    "assigned_to_id" TEXT,
    "assigned_date" TIMESTAMP(3),
    "email_template_id" TEXT,
    "communication_method_id" TEXT,
    "connector_token" TEXT,
    "cc_contact_id_1" TEXT,
    "cc_contact_id_2" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "office_id" TEXT NOT NULL,

    CONSTRAINT "people_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partner" (
    "id" TEXT NOT NULL,
    "org_people_flag" TEXT NOT NULL,
    "organization_name" TEXT,
    "listed_as" TEXT,
    "logo_url" TEXT,
    "organization_type_id" TEXT,
    "address" TEXT,
    "city" TEXT,
    "state" TEXT,
    "zip" TEXT,
    "phone_number" TEXT,
    "email" TEXT,
    "website" TEXT,
    "priority" INTEGER NOT NULL DEFAULT 5,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "office_id" TEXT NOT NULL,

    CONSTRAINT "partner_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partner_role" (
    "id" TEXT NOT NULL,
    "partner_id" TEXT NOT NULL,
    "role_description" TEXT NOT NULL,
    "people_id" TEXT,

    CONSTRAINT "partner_role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "relationship" (
    "id" TEXT NOT NULL,
    "people_id" TEXT NOT NULL,
    "target_person_id" TEXT NOT NULL,
    "partner_role_id" TEXT,
    "last_reviewed_date" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "relationship_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "relationship_to_type" (
    "relationship_id" TEXT NOT NULL,
    "relationship_type_id" TEXT NOT NULL,

    CONSTRAINT "relationship_to_type_pkey" PRIMARY KEY ("relationship_id","relationship_type_id")
);

-- CreateTable
CREATE TABLE "connection" (
    "id" TEXT NOT NULL,
    "people_id" TEXT NOT NULL,
    "partner_role_id" TEXT NOT NULL,
    "connection_date" TIMESTAMP(3) NOT NULL,
    "connection_time" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "connection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "happening" (
    "id" TEXT NOT NULL,
    "happening_date" TIMESTAMP(3) NOT NULL,
    "happening_time" TEXT,
    "happening_description" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "happening_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "happening_response" (
    "id" TEXT NOT NULL,
    "people_id" TEXT NOT NULL,
    "happening_id" TEXT NOT NULL,
    "response_date" TIMESTAMP(3),
    "response_time" TEXT,
    "response_notes" TEXT,
    "is_public" BOOLEAN NOT NULL DEFAULT true,
    "platform" TEXT,
    "platform_link" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "happening_response_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_assignment" (
    "id" TEXT NOT NULL,
    "partner_role_id" TEXT NOT NULL,
    "people_id" TEXT NOT NULL,
    "start_date" TIMESTAMP(3),
    "end_date" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_assignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "event" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "event_date" TIMESTAMP(3),
    "event_time" TEXT,
    "location" TEXT,
    "track_seating" BOOLEAN NOT NULL DEFAULT true,
    "track_meals" BOOLEAN NOT NULL DEFAULT true,
    "seating_layout" JSONB,
    "ticket_price" INTEGER,
    "meal_cost" INTEGER,
    "stripe_product_id" TEXT,
    "cc_list_id" TEXT,
    "cc_sync_count" INTEGER NOT NULL DEFAULT 0,
    "created_by_id" TEXT NOT NULL,
    "office_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "event_invite" (
    "id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "people_id" TEXT,
    "rsvp_status" TEXT NOT NULL DEFAULT 'PENDING',
    "rsvp_date" TIMESTAMP(3),
    "meal" TEXT NOT NULL DEFAULT 'Standard',
    "dietary" JSONB NOT NULL DEFAULT '[]',
    "notes" TEXT,
    "group" TEXT NOT NULL DEFAULT '',
    "table_id" TEXT,
    "seat_index" INTEGER,
    "attended" BOOLEAN NOT NULL DEFAULT false,
    "tax_deductible_override" INTEGER,
    "guest_name" TEXT,
    "guest_email" TEXT,
    "is_guest" BOOLEAN NOT NULL DEFAULT false,
    "is_placeholder" BOOLEAN NOT NULL DEFAULT false,
    "ticket_type" TEXT NOT NULL DEFAULT 'Regular',
    "seating_request" TEXT,
    "table_request" TEXT,
    "sponsored_seats" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "event_invite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "event_notice" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "conditions" JSONB NOT NULL DEFAULT '[]',
    "condition_logic" TEXT NOT NULL DEFAULT 'AND',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "office_id" TEXT NOT NULL,
    "event_id" TEXT,
    "fundraiser_id" TEXT,
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "event_notice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "person_tag" (
    "id" TEXT NOT NULL,
    "person_id" TEXT NOT NULL,
    "tag_id" TEXT NOT NULL,

    CONSTRAINT "person_tag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partner_tag" (
    "id" TEXT NOT NULL,
    "partner_id" TEXT NOT NULL,
    "tag_id" TEXT NOT NULL,

    CONSTRAINT "partner_tag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partner_role_tag" (
    "id" TEXT NOT NULL,
    "partner_role_id" TEXT NOT NULL,
    "tag_id" TEXT NOT NULL,

    CONSTRAINT "partner_role_tag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integration_token" (
    "id" TEXT NOT NULL,
    "office_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'constant_contact',
    "provider_account_id" TEXT,
    "access_token" TEXT NOT NULL,
    "refresh_token" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "integration_token_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fundraiser" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "goal_amount" INTEGER NOT NULL,
    "current_amount" INTEGER NOT NULL DEFAULT 0,
    "preset_amounts" JSONB NOT NULL DEFAULT '[2500, 5000, 10000]',
    "slug" TEXT NOT NULL,
    "start_date" TIMESTAMP(3),
    "end_date" TIMESTAMP(3),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "stripe_product_id" TEXT,
    "zeffy_campaign_id" TEXT,
    "event_id" TEXT,
    "solicitor_tag_id" TEXT,
    "office_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fundraiser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sponsorship_level" (
    "id" TEXT NOT NULL,
    "fundraiser_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "seats" INTEGER,
    "valet_passes" INTEGER,
    "description" TEXT,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sponsorship_level_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fundraiser_solicitation" (
    "id" TEXT NOT NULL,
    "fundraiser_id" TEXT NOT NULL,
    "people_id" TEXT,
    "partner_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "channel" TEXT NOT NULL DEFAULT 'EMAIL',
    "solicitor_id" TEXT,
    "ask_amount" INTEGER,
    "pledge_amount" INTEGER,
    "pledge_date" TIMESTAMP(3),
    "pal_written_at" TIMESTAMP(3),
    "pal_sent_at" TIMESTAMP(3),
    "nfg_entered" BOOLEAN NOT NULL DEFAULT false,
    "nfg_updated" BOOLEAN NOT NULL DEFAULT false,
    "form_in_drive" BOOLEAN NOT NULL DEFAULT false,
    "sponsorship_level_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fundraiser_solicitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "donation" (
    "id" TEXT NOT NULL,
    "fundraiser_id" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "donor_name" TEXT,
    "donor_email" TEXT,
    "people_id" TEXT,
    "sponsorship_level_id" TEXT,
    "partner_id" TEXT,
    "sponsored_seats" INTEGER,
    "assumed_seats" INTEGER,
    "seats_used" INTEGER,
    "seats_released" INTEGER,
    "attendance_plan" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "is_anonymous" BOOLEAN NOT NULL DEFAULT false,
    "payment_method" TEXT NOT NULL DEFAULT 'stripe',
    "stripe_payment_id" TEXT,
    "zeffy_payment_id" TEXT,
    "stripe_sub_id" TEXT,
    "is_recurring" BOOLEAN NOT NULL DEFAULT false,
    "recurring_interval" TEXT,
    "tribute_type" TEXT,
    "tribute_name" TEXT,
    "is_tax_deductible" BOOLEAN NOT NULL DEFAULT true,
    "tax_deductible_amount" INTEGER,
    "notes" TEXT,
    "seats_change_note" TEXT,
    "cal_written_at" TIMESTAMP(3),
    "cal_sent_at" TIMESTAMP(3),
    "approval_status" TEXT NOT NULL DEFAULT 'AUTO_APPROVED',
    "qb_sync_status" TEXT NOT NULL DEFAULT 'NOT_SYNCED',
    "qb_receipt_id" TEXT,
    "donated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "donation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_campaign" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "theme" TEXT NOT NULL DEFAULT 'classic',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "sent_at" TIMESTAMP(3),
    "office_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "email_campaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_recipient" (
    "id" TEXT NOT NULL,
    "campaign_id" TEXT NOT NULL,
    "people_id" TEXT,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "token" TEXT NOT NULL,
    "sent_at" TIMESTAMP(3),
    "opened_at" TIMESTAMP(3),
    "open_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_recipient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "person_note" (
    "id" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "people_id" TEXT NOT NULL,
    "author_id" TEXT NOT NULL,

    CONSTRAINT "person_note_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "solicitation_note" (
    "id" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "solicitation_id" TEXT NOT NULL,
    "author_id" TEXT NOT NULL,

    CONSTRAINT "solicitation_note_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_template" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "office_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "saved_search" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "filters" JSONB NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "saved_search_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "office_name_key" ON "office"("name");

-- CreateIndex
CREATE UNIQUE INDEX "user_email_key" ON "user"("email");

-- CreateIndex
CREATE INDEX "user_office_id_idx" ON "user"("office_id");

-- CreateIndex
CREATE UNIQUE INDEX "passkey_credential_id_key" ON "passkey"("credential_id");

-- CreateIndex
CREATE INDEX "passkey_user_id_idx" ON "passkey"("user_id");

-- CreateIndex
CREATE INDEX "login_attempt_email_created_at_idx" ON "login_attempt"("email", "created_at");

-- CreateIndex
CREATE INDEX "login_attempt_ip_address_created_at_idx" ON "login_attempt"("ip_address", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "organization_type_type_name_key" ON "organization_type"("type_name");

-- CreateIndex
CREATE UNIQUE INDEX "organization_type_color_org_type_id_office_id_key" ON "organization_type_color"("org_type_id", "office_id");

-- CreateIndex
CREATE UNIQUE INDEX "communication_method_name_key" ON "communication_method"("name");

-- CreateIndex
CREATE UNIQUE INDEX "dietary_option_name_office_id_key" ON "dietary_option"("name", "office_id");

-- CreateIndex
CREATE INDEX "tag_office_id_idx" ON "tag"("office_id");

-- CreateIndex
CREATE UNIQUE INDEX "tag_name_office_id_key" ON "tag"("name", "office_id");

-- CreateIndex
CREATE UNIQUE INDEX "people_connector_token_key" ON "people"("connector_token");

-- CreateIndex
CREATE INDEX "people_office_id_idx" ON "people"("office_id");

-- CreateIndex
CREATE UNIQUE INDEX "people_name_office_unique" ON "people"("prefix", "first_name", "middle_initial", "last_name", "office_id");

-- CreateIndex
CREATE INDEX "partner_office_id_idx" ON "partner"("office_id");

-- CreateIndex
CREATE UNIQUE INDEX "relationship_people_id_target_person_id_key" ON "relationship"("people_id", "target_person_id");

-- CreateIndex
CREATE INDEX "event_office_id_idx" ON "event"("office_id");

-- CreateIndex
CREATE INDEX "event_invite_event_id_idx" ON "event_invite"("event_id");

-- CreateIndex
CREATE UNIQUE INDEX "event_invite_event_id_people_id_key" ON "event_invite"("event_id", "people_id");

-- CreateIndex
CREATE INDEX "event_notice_office_id_idx" ON "event_notice"("office_id");

-- CreateIndex
CREATE INDEX "event_notice_event_id_idx" ON "event_notice"("event_id");

-- CreateIndex
CREATE INDEX "event_notice_fundraiser_id_idx" ON "event_notice"("fundraiser_id");

-- CreateIndex
CREATE UNIQUE INDEX "person_tag_person_id_tag_id_key" ON "person_tag"("person_id", "tag_id");

-- CreateIndex
CREATE UNIQUE INDEX "partner_tag_partner_id_tag_id_key" ON "partner_tag"("partner_id", "tag_id");

-- CreateIndex
CREATE UNIQUE INDEX "partner_role_tag_partner_role_id_tag_id_key" ON "partner_role_tag"("partner_role_id", "tag_id");

-- CreateIndex
CREATE INDEX "integration_token_office_id_idx" ON "integration_token"("office_id");

-- CreateIndex
CREATE UNIQUE INDEX "integration_token_office_id_provider_key" ON "integration_token"("office_id", "provider");

-- CreateIndex
CREATE UNIQUE INDEX "fundraiser_slug_key" ON "fundraiser"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "fundraiser_zeffy_campaign_id_key" ON "fundraiser"("zeffy_campaign_id");

-- CreateIndex
CREATE INDEX "fundraiser_office_id_idx" ON "fundraiser"("office_id");

-- CreateIndex
CREATE INDEX "fundraiser_slug_idx" ON "fundraiser"("slug");

-- CreateIndex
CREATE INDEX "sponsorship_level_fundraiser_id_idx" ON "sponsorship_level"("fundraiser_id");

-- CreateIndex
CREATE INDEX "fundraiser_solicitation_fundraiser_id_idx" ON "fundraiser_solicitation"("fundraiser_id");

-- CreateIndex
CREATE INDEX "fundraiser_solicitation_people_id_idx" ON "fundraiser_solicitation"("people_id");

-- CreateIndex
CREATE INDEX "fundraiser_solicitation_partner_id_idx" ON "fundraiser_solicitation"("partner_id");

-- CreateIndex
CREATE INDEX "fundraiser_solicitation_solicitor_id_idx" ON "fundraiser_solicitation"("solicitor_id");

-- CreateIndex
CREATE UNIQUE INDEX "fundraiser_solicitation_fundraiser_id_people_id_key" ON "fundraiser_solicitation"("fundraiser_id", "people_id");

-- CreateIndex
CREATE UNIQUE INDEX "fundraiser_solicitation_fundraiser_id_partner_id_key" ON "fundraiser_solicitation"("fundraiser_id", "partner_id");

-- CreateIndex
CREATE UNIQUE INDEX "donation_stripe_payment_id_key" ON "donation"("stripe_payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "donation_zeffy_payment_id_key" ON "donation"("zeffy_payment_id");

-- CreateIndex
CREATE INDEX "donation_fundraiser_id_idx" ON "donation"("fundraiser_id");

-- CreateIndex
CREATE INDEX "donation_people_id_idx" ON "donation"("people_id");

-- CreateIndex
CREATE INDEX "donation_approval_status_idx" ON "donation"("approval_status");

-- CreateIndex
CREATE INDEX "email_campaign_office_id_idx" ON "email_campaign"("office_id");

-- CreateIndex
CREATE UNIQUE INDEX "email_recipient_token_key" ON "email_recipient"("token");

-- CreateIndex
CREATE INDEX "email_recipient_campaign_id_idx" ON "email_recipient"("campaign_id");

-- CreateIndex
CREATE INDEX "person_note_people_id_idx" ON "person_note"("people_id");

-- CreateIndex
CREATE INDEX "solicitation_note_solicitation_id_idx" ON "solicitation_note"("solicitation_id");

-- CreateIndex
CREATE INDEX "email_template_office_id_idx" ON "email_template"("office_id");

-- CreateIndex
CREATE INDEX "saved_search_user_id_idx" ON "saved_search"("user_id");

-- AddForeignKey
ALTER TABLE "user" ADD CONSTRAINT "user_office_id_fkey" FOREIGN KEY ("office_id") REFERENCES "office"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "passkey" ADD CONSTRAINT "passkey_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_type_color" ADD CONSTRAINT "organization_type_color_org_type_id_fkey" FOREIGN KEY ("org_type_id") REFERENCES "organization_type"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_type_color" ADD CONSTRAINT "organization_type_color_office_id_fkey" FOREIGN KEY ("office_id") REFERENCES "office"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dietary_option" ADD CONSTRAINT "dietary_option_office_id_fkey" FOREIGN KEY ("office_id") REFERENCES "office"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tag" ADD CONSTRAINT "tag_office_id_fkey" FOREIGN KEY ("office_id") REFERENCES "office"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "people" ADD CONSTRAINT "people_assigned_to_id_fkey" FOREIGN KEY ("assigned_to_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "people" ADD CONSTRAINT "people_email_template_id_fkey" FOREIGN KEY ("email_template_id") REFERENCES "email_template"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "people" ADD CONSTRAINT "people_communication_method_id_fkey" FOREIGN KEY ("communication_method_id") REFERENCES "communication_method"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "people" ADD CONSTRAINT "people_office_id_fkey" FOREIGN KEY ("office_id") REFERENCES "office"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner" ADD CONSTRAINT "partner_organization_type_id_fkey" FOREIGN KEY ("organization_type_id") REFERENCES "organization_type"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner" ADD CONSTRAINT "partner_office_id_fkey" FOREIGN KEY ("office_id") REFERENCES "office"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_role" ADD CONSTRAINT "partner_role_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "partner"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_role" ADD CONSTRAINT "partner_role_people_id_fkey" FOREIGN KEY ("people_id") REFERENCES "people"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "relationship" ADD CONSTRAINT "relationship_people_id_fkey" FOREIGN KEY ("people_id") REFERENCES "people"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "relationship" ADD CONSTRAINT "relationship_target_person_id_fkey" FOREIGN KEY ("target_person_id") REFERENCES "people"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "relationship" ADD CONSTRAINT "relationship_partner_role_id_fkey" FOREIGN KEY ("partner_role_id") REFERENCES "partner_role"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "relationship_to_type" ADD CONSTRAINT "relationship_to_type_relationship_id_fkey" FOREIGN KEY ("relationship_id") REFERENCES "relationship"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "relationship_to_type" ADD CONSTRAINT "relationship_to_type_relationship_type_id_fkey" FOREIGN KEY ("relationship_type_id") REFERENCES "relationship_type"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connection" ADD CONSTRAINT "connection_people_id_fkey" FOREIGN KEY ("people_id") REFERENCES "people"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connection" ADD CONSTRAINT "connection_partner_role_id_fkey" FOREIGN KEY ("partner_role_id") REFERENCES "partner_role"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "happening_response" ADD CONSTRAINT "happening_response_people_id_fkey" FOREIGN KEY ("people_id") REFERENCES "people"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "happening_response" ADD CONSTRAINT "happening_response_happening_id_fkey" FOREIGN KEY ("happening_id") REFERENCES "happening"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_assignment" ADD CONSTRAINT "role_assignment_partner_role_id_fkey" FOREIGN KEY ("partner_role_id") REFERENCES "partner_role"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_assignment" ADD CONSTRAINT "role_assignment_people_id_fkey" FOREIGN KEY ("people_id") REFERENCES "people"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event" ADD CONSTRAINT "event_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event" ADD CONSTRAINT "event_office_id_fkey" FOREIGN KEY ("office_id") REFERENCES "office"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_invite" ADD CONSTRAINT "event_invite_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_invite" ADD CONSTRAINT "event_invite_people_id_fkey" FOREIGN KEY ("people_id") REFERENCES "people"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_notice" ADD CONSTRAINT "event_notice_office_id_fkey" FOREIGN KEY ("office_id") REFERENCES "office"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_notice" ADD CONSTRAINT "event_notice_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_notice" ADD CONSTRAINT "event_notice_fundraiser_id_fkey" FOREIGN KEY ("fundraiser_id") REFERENCES "fundraiser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_notice" ADD CONSTRAINT "event_notice_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "person_tag" ADD CONSTRAINT "person_tag_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "people"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "person_tag" ADD CONSTRAINT "person_tag_tag_id_fkey" FOREIGN KEY ("tag_id") REFERENCES "tag"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_tag" ADD CONSTRAINT "partner_tag_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "partner"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_tag" ADD CONSTRAINT "partner_tag_tag_id_fkey" FOREIGN KEY ("tag_id") REFERENCES "tag"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_role_tag" ADD CONSTRAINT "partner_role_tag_partner_role_id_fkey" FOREIGN KEY ("partner_role_id") REFERENCES "partner_role"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_role_tag" ADD CONSTRAINT "partner_role_tag_tag_id_fkey" FOREIGN KEY ("tag_id") REFERENCES "tag"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_token" ADD CONSTRAINT "integration_token_office_id_fkey" FOREIGN KEY ("office_id") REFERENCES "office"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fundraiser" ADD CONSTRAINT "fundraiser_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "event"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fundraiser" ADD CONSTRAINT "fundraiser_solicitor_tag_id_fkey" FOREIGN KEY ("solicitor_tag_id") REFERENCES "tag"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fundraiser" ADD CONSTRAINT "fundraiser_office_id_fkey" FOREIGN KEY ("office_id") REFERENCES "office"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sponsorship_level" ADD CONSTRAINT "sponsorship_level_fundraiser_id_fkey" FOREIGN KEY ("fundraiser_id") REFERENCES "fundraiser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fundraiser_solicitation" ADD CONSTRAINT "fundraiser_solicitation_fundraiser_id_fkey" FOREIGN KEY ("fundraiser_id") REFERENCES "fundraiser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fundraiser_solicitation" ADD CONSTRAINT "fundraiser_solicitation_people_id_fkey" FOREIGN KEY ("people_id") REFERENCES "people"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fundraiser_solicitation" ADD CONSTRAINT "fundraiser_solicitation_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "partner"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fundraiser_solicitation" ADD CONSTRAINT "fundraiser_solicitation_solicitor_id_fkey" FOREIGN KEY ("solicitor_id") REFERENCES "people"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fundraiser_solicitation" ADD CONSTRAINT "fundraiser_solicitation_sponsorship_level_id_fkey" FOREIGN KEY ("sponsorship_level_id") REFERENCES "sponsorship_level"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "donation" ADD CONSTRAINT "donation_fundraiser_id_fkey" FOREIGN KEY ("fundraiser_id") REFERENCES "fundraiser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "donation" ADD CONSTRAINT "donation_people_id_fkey" FOREIGN KEY ("people_id") REFERENCES "people"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "donation" ADD CONSTRAINT "donation_sponsorship_level_id_fkey" FOREIGN KEY ("sponsorship_level_id") REFERENCES "sponsorship_level"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "donation" ADD CONSTRAINT "donation_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "partner"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_campaign" ADD CONSTRAINT "email_campaign_office_id_fkey" FOREIGN KEY ("office_id") REFERENCES "office"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_recipient" ADD CONSTRAINT "email_recipient_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "email_campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_recipient" ADD CONSTRAINT "email_recipient_people_id_fkey" FOREIGN KEY ("people_id") REFERENCES "people"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "person_note" ADD CONSTRAINT "person_note_people_id_fkey" FOREIGN KEY ("people_id") REFERENCES "people"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "person_note" ADD CONSTRAINT "person_note_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "solicitation_note" ADD CONSTRAINT "solicitation_note_solicitation_id_fkey" FOREIGN KEY ("solicitation_id") REFERENCES "fundraiser_solicitation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "solicitation_note" ADD CONSTRAINT "solicitation_note_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_template" ADD CONSTRAINT "email_template_office_id_fkey" FOREIGN KEY ("office_id") REFERENCES "office"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_search" ADD CONSTRAINT "saved_search_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

