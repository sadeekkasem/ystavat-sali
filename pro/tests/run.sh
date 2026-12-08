#!/bin/sh
# Recreates the test database and runs the security tests. Usage: sh tests/run.sh
set -e
P="psql -h /tmp -p 5433 -U postgres -v ON_ERROR_STOP=1 -q"
$P -c "drop database if exists salon_test" -c "create database salon_test"
$P -d salon_test -f tests/supabase_shim.sql
$P -d salon_test -f supabase/schema.sql
$P -d salon_test -f tests/security_tests.sql
