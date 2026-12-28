\getenv database POSTGRES_DB
\getenv migration_user REVIEW_MIGRATION_USER
\getenv migration_password REVIEW_MIGRATION_PASSWORD

SET log_statement = 'none';
SET log_min_error_statement = 'panic';
CREATE ROLE :"migration_user" LOGIN NOINHERIT PASSWORD :'migration_password';
GRANT CONNECT, CREATE ON DATABASE :"database" TO :"migration_user";
CREATE SCHEMA review AUTHORIZATION :"migration_user";
CREATE SCHEMA drizzle AUTHORIZATION :"migration_user";
