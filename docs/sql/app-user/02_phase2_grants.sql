-- Grants for the move from PL/SQL packages to plain SQL ("Phase 2"). Run as
-- ADMIN, in script mode (F5), when 01 was last run before that change.
-- Grants only: safe to re-run. A failing line names a missing table.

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

-- Check: the rounds tables should list SELECT.
SELECT table_name, LISTAGG(privilege, ', ') WITHIN GROUP (ORDER BY privilege) AS granted
  FROM dba_tab_privs
 WHERE grantee = 'GCODE_EVENTS_APP' AND table_name LIKE 'GCODE_EVENT_ROUND%'
 GROUP BY table_name;

-- If rounds still fail with the grants in place, a column is missing. This
-- runs the app's own read and shows the real error:
SELECT r.id, r.event_id, r.sort_order, r.name, r.description, r.round_mode,
       r.start_time, r.end_time, r.judge_weight, r.audience_weight,
       r.judge_scoring_enabled, r.audience_scoring_enabled,
       (SELECT COUNT(*) FROM wksp_gcode2.gcode_event_round_rubrics ru
         WHERE ru.round_id = r.id) AS rubric_rows
  FROM wksp_gcode2.gcode_event_rounds r
 WHERE r.event_id = 801;
