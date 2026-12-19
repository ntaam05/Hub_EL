BEGIN TRY

BEGIN TRAN;

-- 1. Add per-user aiContent column to user_inventory (nullable for safe non-blocking rollout)
IF COL_LENGTH(N'dbo.user_inventory', N'aiContent') IS NULL
BEGIN
    ALTER TABLE [dbo].[user_inventory]
    ADD [aiContent] NVARCHAR(MAX) NULL;
END;

-- 2. Backfill from user's latest quiz attempt lessonSnapshot when available,
--    otherwise fall back to global wiki_cards.aiContent for owned cards.
--    Execute via sp_executesql so SQL Server compiles UPDATE after ALTER TABLE adds [aiContent].
EXEC sp_executesql N'
;WITH LatestAttempt AS (
    SELECT
        [userId],
        [cardId],
        [lessonSnapshot],
        ROW_NUMBER() OVER (PARTITION BY [userId], [cardId] ORDER BY [createdAt] DESC, [id] DESC) AS rn
    FROM [dbo].[wiki_quiz_attempts]
    WHERE [lessonSnapshot] IS NOT NULL
)
UPDATE ui
SET ui.[aiContent] = COALESCE(
    la.[lessonSnapshot],
    CASE
        WHEN wc.[aiContent] IS NOT NULL AND wc.[aiContent] <> N''Chưa generate''
        THEN wc.[aiContent]
        ELSE NULL
    END
)
FROM [dbo].[user_inventory] ui
INNER JOIN [dbo].[wiki_cards] wc ON wc.[id] = ui.[cardId]
LEFT JOIN LatestAttempt la ON la.[userId] = ui.[userId] AND la.[cardId] = ui.[cardId] AND la.rn = 1
WHERE ui.[aiContent] IS NULL;
';

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
