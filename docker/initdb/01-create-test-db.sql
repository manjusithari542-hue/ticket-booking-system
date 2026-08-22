-- Runs once, only when the data volume is first created.
-- Creates the isolated database Vitest uses so tests never touch app data.
CREATE DATABASE ticketing_test;
