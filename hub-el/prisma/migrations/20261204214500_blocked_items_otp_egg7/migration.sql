BEGIN TRY

BEGIN TRAN;

-- ISS-15 (EGG-7): Persist consecutive duplicate Gacha streak on user_stats
ALTER TABLE [dbo].[user_stats] ADD [consecutiveDupes] INT NOT NULL CONSTRAINT [user_stats_consecutiveDupes_df] DEFAULT 0;

-- ISS-20: Persist OTP failed attempt counter and lockout expiry on verification_codes
ALTER TABLE [dbo].[verification_codes] ADD [attempts] INT NOT NULL CONSTRAINT [verification_codes_attempts_df] DEFAULT 0,
[lockedUntil] DATETIME2 NULL;

-- CreateIndex: Optimize latest OTP lookup and resend cooldown checks by email
CREATE NONCLUSTERED INDEX [verification_codes_email_createdAt_idx] ON [dbo].[verification_codes]([email], [createdAt]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
