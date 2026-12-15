ALTER TABLE profiles ADD COLUMN terminal_settings TEXT NOT NULL
    DEFAULT '{"term":"xterm-256color","cols":80,"rows":24,"scrollback":4000}'
    CHECK (json_valid(terminal_settings));
