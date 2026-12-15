CREATE TABLE folders (
    path TEXT PRIMARY KEY NOT NULL
) STRICT;

CREATE TABLE profiles (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    folder TEXT REFERENCES folders(path),
    protocol TEXT NOT NULL CHECK (protocol IN ('ssh', 'telnet')),
    host TEXT NOT NULL,
    port INTEGER NOT NULL CHECK (port BETWEEN 1 AND 65535),
    username TEXT NOT NULL DEFAULT ''
) STRICT;

CREATE INDEX profiles_order ON profiles(folder, name, id);

CREATE TABLE known_hosts (
    host TEXT NOT NULL,
    port INTEGER NOT NULL CHECK (port BETWEEN 1 AND 65535),
    fingerprint TEXT NOT NULL,
    PRIMARY KEY (host, port)
) STRICT;
