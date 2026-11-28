-- Drop in-app notification inbox if an earlier revision created it.
DROP TABLE IF EXISTS "notifications";
DROP TYPE IF EXISTS "NotificationKind";
