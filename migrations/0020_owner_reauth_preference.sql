-- Private owner preference; existing owners retain the stronger default.
ALTER TABLE portfolio.owner_profile
 ADD COLUMN reauth_mode text NOT NULL DEFAULT 'both'
   CHECK (reauth_mode IN ('password','mfa','both')),
 ADD COLUMN reauth_version integer NOT NULL DEFAULT 1 CHECK (reauth_version>0);
