\getenv database POSTGRES_DB
\getenv runtime_user REVIEW_RUNTIME_USER
\getenv runtime_password REVIEW_RUNTIME_PASSWORD

SET log_statement = 'none';
SET log_min_error_statement = 'panic';
CREATE ROLE :"runtime_user" LOGIN NOINHERIT PASSWORD :'runtime_password';
REVOKE ALL ON DATABASE :"database" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"database" TO :"runtime_user";
