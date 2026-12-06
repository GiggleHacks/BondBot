ALTER TABLE "deployment_settings"
  ADD COLUMN "signUpPage" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "hideSignIn" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "signedOutRedirectUrl" TEXT;
