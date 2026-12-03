-- Mailer for the events app. Run as ADMIN, in SQL (script mode, F5).
--
-- The app sends every mail through wksp_gcode2.gcode_mail_api.send. That
-- package is SHARED with the other APEX app, so this script never replaces
-- it: it creates it only when it does not exist at all. Safe to re-run.

SET SERVEROUTPUT ON

DECLARE
  v_found NUMBER;
BEGIN
  SELECT COUNT(*) INTO v_found
    FROM all_objects
   WHERE owner = 'WKSP_GCODE2'
     AND object_name = 'GCODE_MAIL_API'
     AND object_type = 'PACKAGE';

  IF v_found > 0 THEN
    DBMS_OUTPUT.PUT_LINE('GCODE_MAIL_API already exists: left as it is.');
    RETURN;
  END IF;

  EXECUTE IMMEDIATE q'[
    CREATE PACKAGE wksp_gcode2.gcode_mail_api AS
      PROCEDURE send(p_to VARCHAR2, p_subject VARCHAR2,
                     p_text CLOB, p_html CLOB);
    END gcode_mail_api;]';

  EXECUTE IMMEDIATE q'[
    CREATE PACKAGE BODY wksp_gcode2.gcode_mail_api AS
      PROCEDURE send(p_to VARCHAR2, p_subject VARCHAR2,
                     p_text CLOB, p_html CLOB) IS
      BEGIN
        apex_util.set_workspace('GCODE');
        apex_mail.send(
          p_to        => p_to,
          p_from      => 'no-reply@gcode.in',
          p_subj      => p_subject,
          p_body      => p_text,
          p_body_html => p_html);
        apex_mail.push_queue;
        COMMIT;
      END send;
    END gcode_mail_api;]';

  DBMS_OUTPUT.PUT_LINE('GCODE_MAIL_API created.');
END;
/

GRANT EXECUTE ON wksp_gcode2.gcode_mail_api TO gcode_events_app;

-- The live room reads its own go-live history from this table.
GRANT SELECT, INSERT ON wksp_gcode2.gcode_event_live_events TO gcode_events_app;

-- Both should say VALID.
SELECT object_type, status
  FROM all_objects
 WHERE owner = 'WKSP_GCODE2' AND object_name = 'GCODE_MAIL_API';

-- Test: put your own address in, uncomment and run.
-- BEGIN
--   wksp_gcode2.gcode_mail_api.send(
--     'you@example.com', 'Mailer test', 'It works.', '<p>It works.</p>');
-- END;
-- /
-- SELECT mail_to, mail_send_error, last_updated_on FROM apex_mail_queue;
