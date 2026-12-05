CREATE TABLE "ticket_attempts" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"key" text NOT NULL,
	"success" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ticket_attempts_kind_check" CHECK ("ticket_attempts"."kind" IN ('passphrase','verify_code','reservation_code','queue_join','payment_notice'))
);
--> statement-breakpoint
ALTER TABLE "ticket_attempts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ticket_audit_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"actor_user_id" text,
	"org_id" text,
	"action" text NOT NULL,
	"target_type" text,
	"target_id" text,
	"detail" jsonb,
	"ip_address" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ticket_audit_logs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ticket_email_verifications" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"session_id" text NOT NULL,
	"email" text NOT NULL,
	"code_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"verified_at" timestamp with time zone,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ticket_email_verifications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ticket_event_stats" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"performance_id" text NOT NULL,
	"reserved_count" integer NOT NULL,
	"cancelled_count" integer NOT NULL,
	"admin_issued_count" integer NOT NULL,
	"checked_in_count" integer NOT NULL,
	"reservation_count" integer NOT NULL,
	"by_phase" jsonb NOT NULL,
	"snapshot_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ticket_event_stats_performance_id_unique" UNIQUE("performance_id")
);
--> statement-breakpoint
ALTER TABLE "ticket_event_stats" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ticket_events" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"hall_id" text NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_by" text,
	"payment_guide" text,
	"bank_name" text,
	"bank_branch" text,
	"bank_account_type" text,
	"bank_account_number" text,
	"bank_account_holder" text,
	"contact_guide" text,
	"entry_heading" text,
	"entry_notice" text,
	"queue_max_active" integer DEFAULT 200 NOT NULL,
	"queue_admit_ttl_seconds" integer DEFAULT 300 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ticket_events_status_check" CHECK ("ticket_events"."status" IN ('draft','open','closed')),
	CONSTRAINT "ticket_events_bank_account_type_check" CHECK ("ticket_events"."bank_account_type" IS NULL OR "ticket_events"."bank_account_type" IN ('ordinary','current')),
	CONSTRAINT "ticket_events_queue_max_active_check" CHECK ("ticket_events"."queue_max_active" > 0),
	CONSTRAINT "ticket_events_queue_admit_ttl_check" CHECK ("ticket_events"."queue_admit_ttl_seconds" > 0)
);
--> statement-breakpoint
ALTER TABLE "ticket_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ticket_gate_staff" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"event_id" text,
	"user_id" text NOT NULL,
	"must_change_password" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ticket_gate_staff_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
ALTER TABLE "ticket_gate_staff" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ticket_halls" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"layout_width" integer NOT NULL,
	"layout_height" integer NOT NULL,
	"source_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ticket_halls" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ticket_mail_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"performance_id" text,
	"order_id" text,
	"kind" text NOT NULL,
	"batch_id" text,
	"to_email" text,
	"status" text DEFAULT 'queued' NOT NULL,
	"provider_message_id" text,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "ticket_mail_logs_kind_check" CHECK ("ticket_mail_logs"."kind" IN ('verification','confirmation','reminder','announcement','admin_cancel','customer_cancel','payment_confirmed')),
	CONSTRAINT "ticket_mail_logs_status_check" CHECK ("ticket_mail_logs"."status" IN ('queued','sent','failed'))
);
--> statement-breakpoint
ALTER TABLE "ticket_mail_logs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ticket_order_notes" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"body" text NOT NULL,
	"actor_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ticket_order_notes_body_check" CHECK (char_length("ticket_order_notes"."body") BETWEEN 1 AND 1000)
);
--> statement-breakpoint
ALTER TABLE "ticket_order_notes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ticket_orders" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"email" text NOT NULL,
	"category_id" text,
	"applicant_name" text NOT NULL,
	"reservation_code" text NOT NULL,
	"manage_token_hash" text NOT NULL,
	"unit_price_yen" integer DEFAULT 0 NOT NULL,
	"payment_status" text DEFAULT 'unpaid' NOT NULL,
	"agreed_at" timestamp with time zone,
	"agreement_version" text,
	"payment_due_at" timestamp with time zone,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ticket_orders_reservation_code_unique" UNIQUE("reservation_code"),
	CONSTRAINT "ticket_orders_manage_token_hash_unique" UNIQUE("manage_token_hash"),
	CONSTRAINT "ticket_orders_applicant_name_check" CHECK (char_length("ticket_orders"."applicant_name") BETWEEN 1 AND 50),
	CONSTRAINT "ticket_orders_unit_price_check" CHECK ("ticket_orders"."unit_price_yen" >= 0),
	CONSTRAINT "ticket_orders_payment_status_check" CHECK ("ticket_orders"."payment_status" IN ('unpaid','paid','not_required'))
);
--> statement-breakpoint
ALTER TABLE "ticket_orders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ticket_payment_notices" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"payer_name" text NOT NULL,
	"paid_on" date NOT NULL,
	"memo" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ticket_payment_notices_order_id_unique" UNIQUE("order_id"),
	CONSTRAINT "ticket_payment_notices_payer_name_check" CHECK (char_length("ticket_payment_notices"."payer_name") BETWEEN 1 AND 50),
	CONSTRAINT "ticket_payment_notices_memo_check" CHECK ("ticket_payment_notices"."memo" IS NULL OR char_length("ticket_payment_notices"."memo") <= 200)
);
--> statement-breakpoint
ALTER TABLE "ticket_payment_notices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ticket_performance_seats" (
	"id" text PRIMARY KEY NOT NULL,
	"performance_id" text NOT NULL,
	"seat_id" text NOT NULL,
	"status" text DEFAULT 'available' NOT NULL,
	"hold_session_id" text,
	"hold_expires_at" timestamp with time zone,
	"ticket_id" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ticket_performance_seats_status_check" CHECK ("ticket_performance_seats"."status" IN ('available','blocked','held','reserved','admin_held')),
	CONSTRAINT "ticket_performance_seats_hold_check" CHECK (("ticket_performance_seats"."status" = 'held' AND "ticket_performance_seats"."hold_session_id" IS NOT NULL AND "ticket_performance_seats"."hold_expires_at" IS NOT NULL) OR ("ticket_performance_seats"."status" <> 'held' AND "ticket_performance_seats"."hold_session_id" IS NULL AND "ticket_performance_seats"."hold_expires_at" IS NULL)),
	CONSTRAINT "ticket_performance_seats_ticket_check" CHECK (("ticket_performance_seats"."status" IN ('reserved','admin_held')) = ("ticket_performance_seats"."ticket_id" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "ticket_performance_seats" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ticket_performances" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"title" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"doors_at" timestamp with time zone,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"description" text,
	"reservation_closes_at" timestamp with time zone,
	"cancel_closes_at" timestamp with time zone,
	"status" text DEFAULT 'draft' NOT NULL,
	"hold_seconds" integer DEFAULT 600 NOT NULL,
	"hold_seat_limit" integer DEFAULT 8 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ticket_performances_status_check" CHECK ("ticket_performances"."status" IN ('draft','published','cancelled')),
	CONSTRAINT "ticket_performances_hold_seconds_check" CHECK ("ticket_performances"."hold_seconds" > 0),
	CONSTRAINT "ticket_performances_hold_seat_limit_check" CHECK ("ticket_performances"."hold_seat_limit" > 0)
);
--> statement-breakpoint
ALTER TABLE "ticket_performances" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ticket_phase_categories" (
	"id" text PRIMARY KEY NOT NULL,
	"type_id" text NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"limit_per_performance" integer,
	"limit_performances" integer,
	"limit_total" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ticket_phase_categories_name_check" CHECK (char_length("ticket_phase_categories"."name") BETWEEN 1 AND 30),
	CONSTRAINT "ticket_phase_categories_limits_check" CHECK (("ticket_phase_categories"."limit_per_performance" IS NULL OR "ticket_phase_categories"."limit_per_performance" > 0) AND ("ticket_phase_categories"."limit_performances" IS NULL OR "ticket_phase_categories"."limit_performances" > 0) AND ("ticket_phase_categories"."limit_total" IS NULL OR "ticket_phase_categories"."limit_total" > 0))
);
--> statement-breakpoint
ALTER TABLE "ticket_phase_categories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ticket_phase_types" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"passphrase_hash" text,
	"price_yen" integer DEFAULT 0 NOT NULL,
	"heading" text,
	"guide" text,
	"closed_message" text,
	"link_key" text,
	"limit_per_performance" integer,
	"limit_performances" integer,
	"limit_total" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ticket_phase_types_price_check" CHECK ("ticket_phase_types"."price_yen" >= 0),
	CONSTRAINT "ticket_phase_types_limits_check" CHECK (("ticket_phase_types"."limit_per_performance" IS NULL OR "ticket_phase_types"."limit_per_performance" > 0) AND ("ticket_phase_types"."limit_performances" IS NULL OR "ticket_phase_types"."limit_performances" > 0) AND ("ticket_phase_types"."limit_total" IS NULL OR "ticket_phase_types"."limit_total" > 0)),
	CONSTRAINT "ticket_phase_types_link_key_check" CHECK ("ticket_phase_types"."link_key" IS NULL OR "ticket_phase_types"."link_key" ~ '^[A-Za-z0-9-]{1,40}$'),
	CONSTRAINT "ticket_phase_types_name_check" CHECK (char_length("ticket_phase_types"."name") BETWEEN 1 AND 30)
);
--> statement-breakpoint
ALTER TABLE "ticket_phase_types" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ticket_phases" (
	"id" text PRIMARY KEY NOT NULL,
	"performance_id" text NOT NULL,
	"type_id" text NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"per_order_limit" integer,
	"total_limit" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ticket_phases_period_check" CHECK ("ticket_phases"."starts_at" IS NULL OR "ticket_phases"."ends_at" IS NULL OR "ticket_phases"."ends_at" > "ticket_phases"."starts_at"),
	CONSTRAINT "ticket_phases_per_order_limit_check" CHECK ("ticket_phases"."per_order_limit" IS NULL OR "ticket_phases"."per_order_limit" > 0),
	CONSTRAINT "ticket_phases_total_limit_check" CHECK ("ticket_phases"."total_limit" IS NULL OR "ticket_phases"."total_limit" > 0)
);
--> statement-breakpoint
ALTER TABLE "ticket_phases" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ticket_reservations" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"performance_id" text NOT NULL,
	"phase_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ticket_reservations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ticket_seat_labels" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ticket_seat_labels_name_check" CHECK (char_length("ticket_seat_labels"."name") BETWEEN 1 AND 20)
);
--> statement-breakpoint
ALTER TABLE "ticket_seat_labels" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ticket_seats" (
	"id" text PRIMARY KEY NOT NULL,
	"hall_id" text NOT NULL,
	"section" text NOT NULL,
	"row_no" integer NOT NULL,
	"seat_no" integer NOT NULL,
	"area" text NOT NULL,
	"x" numeric(7, 2) NOT NULL,
	"y" numeric(7, 2) NOT NULL,
	"rotation" numeric(5, 1) DEFAULT 0 NOT NULL,
	"is_movable" boolean DEFAULT false NOT NULL,
	"is_wheelchair" boolean DEFAULT false NOT NULL,
	CONSTRAINT "ticket_seats_section_check" CHECK ("ticket_seats"."section" IN ('1-2F','3F','4F'))
);
--> statement-breakpoint
ALTER TABLE "ticket_seats" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ticket_tickets" (
	"id" text PRIMARY KEY NOT NULL,
	"performance_id" text NOT NULL,
	"seat_id" text NOT NULL,
	"reservation_id" text,
	"kind" text NOT NULL,
	"label_id" text,
	"note" text,
	"token" text NOT NULL,
	"status" text DEFAULT 'valid' NOT NULL,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" text,
	"checked_in_at" timestamp with time zone,
	"checked_in_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ticket_tickets_token_unique" UNIQUE("token"),
	CONSTRAINT "ticket_tickets_kind_check" CHECK ("ticket_tickets"."kind" IN ('reservation','admin')),
	CONSTRAINT "ticket_tickets_status_check" CHECK ("ticket_tickets"."status" IN ('valid','cancelled')),
	CONSTRAINT "ticket_tickets_cancelled_by_check" CHECK ("ticket_tickets"."cancelled_by" IS NULL OR "ticket_tickets"."cancelled_by" IN ('customer','admin')),
	CONSTRAINT "ticket_tickets_kind_reservation_check" CHECK (("ticket_tickets"."kind" = 'reservation' AND "ticket_tickets"."reservation_id" IS NOT NULL) OR ("ticket_tickets"."kind" = 'admin' AND "ticket_tickets"."reservation_id" IS NULL)),
	CONSTRAINT "ticket_tickets_cancelled_at_check" CHECK (("ticket_tickets"."status" = 'cancelled') = ("ticket_tickets"."cancelled_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "ticket_tickets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ticket_waiting_entries" (
	"id" text PRIMARY KEY NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "ticket_waiting_entries_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"event_id" text NOT NULL,
	"session_id" text NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"admitted_at" timestamp with time zone,
	"admit_expires_at" timestamp with time zone,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ticket_waiting_entries_status_check" CHECK ("ticket_waiting_entries"."status" IN ('waiting','admitted','expired','done'))
);
--> statement-breakpoint
ALTER TABLE "ticket_waiting_entries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ticket_audit_logs" ADD CONSTRAINT "ticket_audit_logs_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_email_verifications" ADD CONSTRAINT "ticket_email_verifications_event_id_ticket_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."ticket_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_event_stats" ADD CONSTRAINT "ticket_event_stats_event_id_ticket_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."ticket_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_event_stats" ADD CONSTRAINT "ticket_event_stats_performance_id_ticket_performances_id_fk" FOREIGN KEY ("performance_id") REFERENCES "public"."ticket_performances"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_events" ADD CONSTRAINT "ticket_events_hall_id_ticket_halls_id_fk" FOREIGN KEY ("hall_id") REFERENCES "public"."ticket_halls"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_events" ADD CONSTRAINT "ticket_events_closed_by_users_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_gate_staff" ADD CONSTRAINT "ticket_gate_staff_event_id_ticket_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."ticket_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_gate_staff" ADD CONSTRAINT "ticket_gate_staff_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_mail_logs" ADD CONSTRAINT "ticket_mail_logs_event_id_ticket_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."ticket_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_mail_logs" ADD CONSTRAINT "ticket_mail_logs_performance_id_ticket_performances_id_fk" FOREIGN KEY ("performance_id") REFERENCES "public"."ticket_performances"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_mail_logs" ADD CONSTRAINT "ticket_mail_logs_order_id_ticket_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."ticket_orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_order_notes" ADD CONSTRAINT "ticket_order_notes_order_id_ticket_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."ticket_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_order_notes" ADD CONSTRAINT "ticket_order_notes_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_orders" ADD CONSTRAINT "ticket_orders_event_id_ticket_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."ticket_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_orders" ADD CONSTRAINT "ticket_orders_category_id_ticket_phase_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."ticket_phase_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_payment_notices" ADD CONSTRAINT "ticket_payment_notices_order_id_ticket_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."ticket_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_performance_seats" ADD CONSTRAINT "ticket_performance_seats_performance_id_ticket_performances_id_fk" FOREIGN KEY ("performance_id") REFERENCES "public"."ticket_performances"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_performance_seats" ADD CONSTRAINT "ticket_performance_seats_seat_id_ticket_seats_id_fk" FOREIGN KEY ("seat_id") REFERENCES "public"."ticket_seats"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_performance_seats" ADD CONSTRAINT "ticket_performance_seats_ticket_id_ticket_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."ticket_tickets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_performances" ADD CONSTRAINT "ticket_performances_event_id_ticket_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."ticket_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_phase_categories" ADD CONSTRAINT "ticket_phase_categories_type_id_ticket_phase_types_id_fk" FOREIGN KEY ("type_id") REFERENCES "public"."ticket_phase_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_phase_types" ADD CONSTRAINT "ticket_phase_types_event_id_ticket_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."ticket_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_phases" ADD CONSTRAINT "ticket_phases_performance_id_ticket_performances_id_fk" FOREIGN KEY ("performance_id") REFERENCES "public"."ticket_performances"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_phases" ADD CONSTRAINT "ticket_phases_type_id_ticket_phase_types_id_fk" FOREIGN KEY ("type_id") REFERENCES "public"."ticket_phase_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_reservations" ADD CONSTRAINT "ticket_reservations_order_id_ticket_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."ticket_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_reservations" ADD CONSTRAINT "ticket_reservations_performance_id_ticket_performances_id_fk" FOREIGN KEY ("performance_id") REFERENCES "public"."ticket_performances"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_reservations" ADD CONSTRAINT "ticket_reservations_phase_id_ticket_phases_id_fk" FOREIGN KEY ("phase_id") REFERENCES "public"."ticket_phases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_seat_labels" ADD CONSTRAINT "ticket_seat_labels_event_id_ticket_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."ticket_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_seats" ADD CONSTRAINT "ticket_seats_hall_id_ticket_halls_id_fk" FOREIGN KEY ("hall_id") REFERENCES "public"."ticket_halls"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_tickets" ADD CONSTRAINT "ticket_tickets_performance_id_ticket_performances_id_fk" FOREIGN KEY ("performance_id") REFERENCES "public"."ticket_performances"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_tickets" ADD CONSTRAINT "ticket_tickets_seat_id_ticket_seats_id_fk" FOREIGN KEY ("seat_id") REFERENCES "public"."ticket_seats"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_tickets" ADD CONSTRAINT "ticket_tickets_reservation_id_ticket_reservations_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."ticket_reservations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_tickets" ADD CONSTRAINT "ticket_tickets_label_id_ticket_seat_labels_id_fk" FOREIGN KEY ("label_id") REFERENCES "public"."ticket_seat_labels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_tickets" ADD CONSTRAINT "ticket_tickets_checked_in_by_users_id_fk" FOREIGN KEY ("checked_in_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_waiting_entries" ADD CONSTRAINT "ticket_waiting_entries_event_id_ticket_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."ticket_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ticket_attempts_kind_key_idx" ON "ticket_attempts" USING btree ("kind","key","created_at");--> statement-breakpoint
CREATE INDEX "ticket_audit_logs_created_idx" ON "ticket_audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "ticket_email_verifications_session_idx" ON "ticket_email_verifications" USING btree ("session_id","created_at");--> statement-breakpoint
CREATE INDEX "ticket_events_org_idx" ON "ticket_events" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "ticket_mail_logs_event_status_idx" ON "ticket_mail_logs" USING btree ("event_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "ticket_mail_logs_reminder_uq" ON "ticket_mail_logs" USING btree ("order_id","performance_id","kind") WHERE "ticket_mail_logs"."kind" = 'reminder';--> statement-breakpoint
CREATE INDEX "ticket_order_notes_order_idx" ON "ticket_order_notes" USING btree ("order_id","created_at");--> statement-breakpoint
CREATE INDEX "ticket_orders_event_email_idx" ON "ticket_orders" USING btree ("event_id","email");--> statement-breakpoint
CREATE UNIQUE INDEX "ticket_performance_seats_performance_seat_uq" ON "ticket_performance_seats" USING btree ("performance_id","seat_id");--> statement-breakpoint
CREATE INDEX "ticket_performance_seats_status_idx" ON "ticket_performance_seats" USING btree ("performance_id","status");--> statement-breakpoint
CREATE INDEX "ticket_performance_seats_hold_expires_idx" ON "ticket_performance_seats" USING btree ("hold_expires_at") WHERE "ticket_performance_seats"."status" = 'held';--> statement-breakpoint
CREATE INDEX "ticket_performances_event_idx" ON "ticket_performances" USING btree ("event_id","sort_order");--> statement-breakpoint
CREATE INDEX "ticket_phase_categories_type_idx" ON "ticket_phase_categories" USING btree ("type_id","sort_order");--> statement-breakpoint
CREATE INDEX "ticket_phase_types_event_idx" ON "ticket_phase_types" USING btree ("event_id","sort_order");--> statement-breakpoint
CREATE UNIQUE INDEX "ticket_phase_types_link_key_uq" ON "ticket_phase_types" USING btree ("event_id","link_key") WHERE "ticket_phase_types"."link_key" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ticket_phases_performance_type_uq" ON "ticket_phases" USING btree ("performance_id","type_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ticket_reservations_order_performance_uq" ON "ticket_reservations" USING btree ("order_id","performance_id");--> statement-breakpoint
CREATE INDEX "ticket_reservations_performance_idx" ON "ticket_reservations" USING btree ("performance_id");--> statement-breakpoint
CREATE INDEX "ticket_seat_labels_event_idx" ON "ticket_seat_labels" USING btree ("event_id","sort_order");--> statement-breakpoint
CREATE UNIQUE INDEX "ticket_seats_hall_row_seat_uq" ON "ticket_seats" USING btree ("hall_id","row_no","seat_no");--> statement-breakpoint
CREATE INDEX "ticket_tickets_reservation_idx" ON "ticket_tickets" USING btree ("reservation_id");--> statement-breakpoint
CREATE INDEX "ticket_tickets_label_idx" ON "ticket_tickets" USING btree ("label_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ticket_tickets_valid_seat_uq" ON "ticket_tickets" USING btree ("performance_id","seat_id") WHERE "ticket_tickets"."status" = 'valid';--> statement-breakpoint
CREATE UNIQUE INDEX "ticket_waiting_entries_event_session_uq" ON "ticket_waiting_entries" USING btree ("event_id","session_id");--> statement-breakpoint
CREATE INDEX "ticket_waiting_entries_queue_idx" ON "ticket_waiting_entries" USING btree ("event_id","status","seq");