-- Least-privilege database user for the Next.js backend
-- (src/infrastructure/database). Run once as ADMIN; NOT applied automatically.
--
-- Why: the app should never connect as ADMIN or as the schema owner
-- WKSP_GCODE2. It gets EXECUTE on the PL/SQL packages it calls (they run with
-- definer rights, so it needs no grants on the tables those packages touch)
-- plus direct SELECT/DML only on tables its own SQL reads or writes.
--
-- After running, set in .env.local:
--   DB_USER=GCODE_EVENTS_APP
--   DB_PASSWORD=<the password below>
--   DB_SCHEMA=WKSP_GCODE2        -- so unqualified names resolve to the owner
--
-- Phase 2 (logic ported to TypeScript) adds table grants here as each
-- package is replaced; revoke the package EXECUTE when its port lands.

CREATE USER gcode_events_app IDENTIFIED BY "<choose-a-strong-password>";
GRANT CREATE SESSION TO gcode_events_app;

-- ── Phase 1: packages the events app calls ────────────────────────────────
GRANT EXECUTE ON wksp_gcode2.gcode_events_api              TO gcode_events_app; -- revocable: no longer used by events (Phase 2)
GRANT EXECUTE ON wksp_gcode2.gcode_event_participants_api  TO gcode_events_app; -- revocable: no longer used by events (Phase 2)
GRANT EXECUTE ON wksp_gcode2.gcode_rounds_api              TO gcode_events_app; -- revocable: no longer used by events (Phase 2)
GRANT EXECUTE ON wksp_gcode2.gcode_ratings_api             TO gcode_events_app; -- revocable: no longer used by events (Phase 2)
GRANT EXECUTE ON wksp_gcode2.gcode_panelists_api           TO gcode_events_app; -- revocable: no longer used by events (Phase 2)
GRANT EXECUTE ON wksp_gcode2.gcode_coupons_api             TO gcode_events_app; -- revocable: no longer used by events (Phase 2)
GRANT EXECUTE ON wksp_gcode2.gcode_upi_claims_api          TO gcode_events_app; -- revocable: no longer used by events (Phase 2)
GRANT EXECUTE ON wksp_gcode2.gcode_cashfree_payments_api   TO gcode_events_app;
GRANT EXECUTE ON wksp_gcode2.gcode_booking_payments_api    TO gcode_events_app;
GRANT EXECUTE ON wksp_gcode2.gcode_event_adv_q_api         TO gcode_events_app; -- revocable: no longer used by events (Phase 2)
GRANT EXECUTE ON wksp_gcode2.gcode_event_enquiries_api     TO gcode_events_app; -- revocable: no longer used by events (Phase 2)
GRANT EXECUTE ON wksp_gcode2.gcode_event_interest_api      TO gcode_events_app; -- revocable: no longer used by events (Phase 2)
GRANT EXECUTE ON wksp_gcode2.gcode_email_api               TO gcode_events_app; -- revocable: templates moved to src/server/email (Phase 2)
GRANT EXECUTE ON wksp_gcode2.gcode_mail_api                TO gcode_events_app;

-- ── Tables read directly by TypeScript repositories ───────────────────────
-- Lookups (src/server/modules/lookups)
GRANT SELECT ON wksp_gcode2.event_types      TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.event_status     TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.mode_of_events   TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.event_categories TO gcode_events_app;

-- Auth (src/server/modules/auth) — ported off AUTH_PKG, which can't run
-- outside ORDS (it writes responses with HTP.print).
GRANT SELECT, INSERT, UPDATE         ON wksp_gcode2.gcode_users           TO gcode_events_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON wksp_gcode2.gcode_pending_users   TO gcode_events_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON wksp_gcode2.gcode_password_resets TO gcode_events_app;
GRANT SELECT                         ON wksp_gcode2.gcode_roles           TO gcode_events_app;

-- Public event reads (src/server/modules/events)
GRANT SELECT ON wksp_gcode2.events                   TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.event_category_map       TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_event_participants TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.event_timeline           TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_event_faqs         TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.event_media              TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.event_social_links       TO gcode_events_app;

-- Organizer writes (src/server/modules/events, modules/questions). Writes go
-- through the packages (EXECUTE above) except these direct statements:
GRANT SELECT         ON wksp_gcode2.mode_of_events                  TO gcode_events_app;
GRANT UPDATE         ON wksp_gcode2.events                          TO gcode_events_app; -- cover/card image upload, linked card image
-- Co-branding partners: full replace (DELETE + INSERT) in the save transaction.
GRANT SELECT, INSERT, DELETE ON wksp_gcode2.gcode_event_partners    TO gcode_events_app;
GRANT SELECT         ON wksp_gcode2.gcode_event_questions           TO gcode_events_app;
GRANT SELECT         ON wksp_gcode2.gcode_event_question_options    TO gcode_events_app;
GRANT SELECT         ON wksp_gcode2.gcode_event_adv_q_settings      TO gcode_events_app;
GRANT SELECT         ON wksp_gcode2.gcode_event_adv_option_settings TO gcode_events_app;
GRANT SELECT         ON wksp_gcode2.gcode_event_adv_options         TO gcode_events_app;
-- event_social_links has no FK to events (no cascade): the app deletes an
-- event's links itself before delete_event.
GRANT DELETE         ON wksp_gcode2.event_social_links              TO gcode_events_app;

-- Participants (src/server/modules/participants)
GRANT SELECT ON wksp_gcode2.participant_question_answers TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_event_adv_answers      TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.participant_youtube_tracks   TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.participant_team_members     TO gcode_events_app;

-- Payments (src/server/modules/coupons, modules/upi-claims). Writes go
-- through the packages; these reads are direct: existence/ownership checks,
-- and the claim list (its cursor returns reviewed_by as a NUMBER, which
-- loses precision for 38-digit user ids).
GRANT SELECT ON wksp_gcode2.gcode_coupons            TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_upi_payment_claims TO gcode_events_app;

-- Rate limiting (src/server/rate-limit): the app owns this table's rows.
-- Table: docs/sql/rate-limits/00_run_on_prod.sql.
GRANT SELECT, INSERT, UPDATE, DELETE ON wksp_gcode2.gcode_rate_limits TO gcode_events_app;

-- Organizer portal + live room (src/server/modules/portal). Tables and views
-- from docs/sql/organizer-portal/01_tables.sql; plain SQL, no package. The
-- views read the existing tables as their owner, so no grants on those.
GRANT SELECT, INSERT, UPDATE, DELETE ON wksp_gcode2.gcode_event_team            TO gcode_events_app;
GRANT SELECT, INSERT, UPDATE         ON wksp_gcode2.gcode_event_share_links     TO gcode_events_app;
GRANT SELECT, INSERT, DELETE         ON wksp_gcode2.gcode_event_checkins        TO gcode_events_app;
GRANT SELECT, INSERT, UPDATE         ON wksp_gcode2.gcode_event_webinar         TO gcode_events_app;
GRANT SELECT, INSERT, UPDATE         ON wksp_gcode2.gcode_event_live_attendance TO gcode_events_app;
GRANT SELECT, INSERT                 ON wksp_gcode2.gcode_event_live_events     TO gcode_events_app;
GRANT SELECT, INSERT                 ON wksp_gcode2.gcode_event_live_blocks     TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_portal_v_events       TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_portal_v_participants TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_portal_v_panelists    TO gcode_events_app;
GRANT SELECT ON wksp_gcode2.gcode_portal_v_money        TO gcode_events_app;
-- The join-link email is GCODE_EMAIL_API.send_join_link_email (EXECUTE above).

-- Event delete (src/server/modules/events/events.delete.service.ts): the
-- purge procedure from docs/sql/event-delete/00_run_on_prod.sql replaces
-- gcode_events_api.delete_event.
GRANT EXECUTE ON wksp_gcode2.gcode_purge_event TO gcode_events_app;

-- Phase 2 (business logic out of the packages). "I'm interested"
-- (src/server/modules/interest): plain SQL replaces
-- gcode_event_interest_api.express_interest. SELECT is needed for the
-- UPDATE's WHERE clause. gcode_users / gcode_pending_users / events are
-- already granted above.
GRANT SELECT, INSERT, UPDATE ON wksp_gcode2.gcode_event_interest TO gcode_events_app;
-- Enquiries (src/server/modules/enquiries): plain SQL replaces
-- gcode_event_enquiries_api.submit_enquiry. events SELECT is granted above.
GRANT INSERT ON wksp_gcode2.gcode_event_enquiries TO gcode_events_app;
-- Panelists (src/server/modules/panelists): plain SQL replaces
-- gcode_panelists_api. The invite email is rendered in TypeScript and sent
-- with gcode_mail_api.send (APEX_MAIL; EXECUTE above).
GRANT SELECT, INSERT, UPDATE, DELETE ON wksp_gcode2.gcode_event_panelists TO gcode_events_app;
-- Coupons (src/server/modules/coupons): plain SQL replaces gcode_coupons_api
-- (gcode_cashfree_payments_api still calls it internally, as its owner).
-- gcode_coupons SELECT is granted above.
GRANT INSERT, UPDATE ON wksp_gcode2.gcode_coupons            TO gcode_events_app;
GRANT SELECT         ON wksp_gcode2.gcode_coupon_redemptions TO gcode_events_app;
-- UPI claims (src/server/modules/upi-claims): plain SQL replaces
-- gcode_upi_claims_api. SELECT is granted above.
GRANT INSERT, UPDATE ON wksp_gcode2.gcode_upi_payment_claims TO gcode_events_app;
-- Rounds (src/server/modules/rounds): plain SQL replaces gcode_rounds_api,
-- including replace_rounds in the event save. The shortlist email goes out
-- through gcode_mail_api. Ratings and live state are only read, by the
-- delete guard (a round with audience history is kept).
GRANT SELECT, INSERT, UPDATE, DELETE ON wksp_gcode2.gcode_event_rounds          TO gcode_events_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON wksp_gcode2.gcode_event_round_rubrics   TO gcode_events_app;
GRANT SELECT, INSERT                 ON wksp_gcode2.gcode_event_round_decisions TO gcode_events_app;
GRANT SELECT, INSERT                 ON wksp_gcode2.gcode_event_round_scores    TO gcode_events_app;
GRANT SELECT                         ON wksp_gcode2.gcode_event_ratings         TO gcode_events_app;
GRANT SELECT                         ON wksp_gcode2.gcode_event_live_state      TO gcode_events_app;
-- Live room ratings (src/server/modules/live): plain SQL replaces
-- gcode_ratings_api. Rating links go out through gcode_mail_api. SELECT on
-- live_state and ratings is granted above (rounds).
GRANT INSERT, UPDATE ON wksp_gcode2.gcode_event_live_state TO gcode_events_app;
GRANT INSERT         ON wksp_gcode2.gcode_event_ratings    TO gcode_events_app;
GRANT SELECT, INSERT ON wksp_gcode2.gcode_event_reactions  TO gcode_events_app;
GRANT UPDATE (performed_at) ON wksp_gcode2.gcode_event_participants TO gcode_events_app;
-- Questions (src/server/modules/questions): plain SQL replaces
-- gcode_events_api.replace_questions and gcode_event_adv_q_api. Deleting a
-- question cascades to its options and answers (FK ON DELETE CASCADE, no
-- privilege needed on those). SELECTs are granted above.
GRANT INSERT, DELETE ON wksp_gcode2.gcode_event_questions           TO gcode_events_app;
GRANT INSERT         ON wksp_gcode2.gcode_event_question_options    TO gcode_events_app;
GRANT INSERT, UPDATE ON wksp_gcode2.gcode_event_adv_q_settings      TO gcode_events_app;
GRANT INSERT, UPDATE ON wksp_gcode2.gcode_event_adv_option_settings TO gcode_events_app;
GRANT INSERT, UPDATE ON wksp_gcode2.gcode_event_adv_options         TO gcode_events_app;
GRANT INSERT, DELETE ON wksp_gcode2.gcode_event_adv_answers         TO gcode_events_app;
-- Events (src/server/modules/events): plain SQL replaces gcode_events_api
-- (get/create/update_event, the replace_* collections, categories). The
-- delete still goes through gcode_purge_event (the database's delete guard).
GRANT INSERT         ON wksp_gcode2.events             TO gcode_events_app;
GRANT INSERT, DELETE ON wksp_gcode2.event_timeline     TO gcode_events_app;
GRANT INSERT         ON wksp_gcode2.event_social_links TO gcode_events_app;
GRANT INSERT, DELETE ON wksp_gcode2.event_media        TO gcode_events_app;
GRANT INSERT, DELETE ON wksp_gcode2.gcode_event_faqs   TO gcode_events_app;
GRANT INSERT, DELETE ON wksp_gcode2.event_category_map TO gcode_events_app;
-- Participants (src/server/modules/participants): plain SQL replaces
-- gcode_event_participants_api. Registering also creates a light account
-- (gcode_users INSERT and gcode_pending_users DELETE are granted above).
GRANT INSERT ON wksp_gcode2.gcode_event_participants TO gcode_events_app;
GRANT UPDATE (status, active, updated_by, updated_on, audio_submission_url,
              audio_submitted_on) ON wksp_gcode2.gcode_event_participants TO gcode_events_app;
GRANT INSERT, DELETE ON wksp_gcode2.participant_question_answers TO gcode_events_app;
-- WhatsApp (src/infrastructure/whatsapp) sends through the shared package:
-- registration thank-you and submission receipt.
GRANT EXECUTE ON wksp_gcode2.gcode_whatsapp_api TO gcode_events_app;
-- Payments, Node path (src/server/modules/payments/cashfree.*, used when
-- PAYMENTS_DRIVER=node). The default path still calls
-- gcode_cashfree_payments_api (EXECUTE above). gcode_coupons UPDATE and
-- event_status SELECT are granted above.
GRANT SELECT, INSERT, UPDATE ON wksp_gcode2.gcode_payment_orders_cf  TO gcode_events_app;
GRANT INSERT                 ON wksp_gcode2.gcode_payment_events_cf  TO gcode_events_app;
GRANT INSERT                 ON wksp_gcode2.gcode_coupon_redemptions TO gcode_events_app;
