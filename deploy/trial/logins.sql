-- Run once as the database owner, after the tables were created. Replace the passwords and don't save this file with them.
create role qms_app_login login password 'REPLACE-1' in role qms_app;
create role qms_sealer_login login password 'REPLACE-2' in role qms_sealer;
create role qms_backup_login login password 'REPLACE-3' in role qms_backup;
