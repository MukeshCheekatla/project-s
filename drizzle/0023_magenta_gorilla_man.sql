CREATE INDEX "consultant_version_team_resume_sha_idx" ON "consultantVersion" USING btree ("teamId","resumeSha256");
