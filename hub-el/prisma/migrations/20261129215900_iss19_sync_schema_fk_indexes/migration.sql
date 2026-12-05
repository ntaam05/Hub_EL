BEGIN TRY

BEGIN TRAN;

-- ============================================================================
-- 1. ADD MISSING COLUMNS ON EXISTING TABLES (IDEMPOTENT FOR DB-PUSHED DEV DBs)
-- ============================================================================

-- users
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'[dbo].[users]') AND name = N'image' AND max_length <> -1)
    EXEC sp_executesql N'ALTER TABLE [dbo].[users] ALTER COLUMN [image] NVARCHAR(max) NULL;';

IF COL_LENGTH(N'dbo.users', N'interests') IS NULL
    EXEC sp_executesql N'ALTER TABLE [dbo].[users] ADD [interests] NVARCHAR(max) NULL;';
IF COL_LENGTH(N'dbo.users', N'searchHistory') IS NULL
    EXEC sp_executesql N'ALTER TABLE [dbo].[users] ADD [searchHistory] NVARCHAR(max) NULL;';
IF COL_LENGTH(N'dbo.users', N'bio') IS NULL
    EXEC sp_executesql N'ALTER TABLE [dbo].[users] ADD [bio] NVARCHAR(500) NULL;';
IF COL_LENGTH(N'dbo.users', N'socialLinks') IS NULL
    EXEC sp_executesql N'ALTER TABLE [dbo].[users] ADD [socialLinks] NVARCHAR(max) NULL;';
IF COL_LENGTH(N'dbo.users', N'privacySettings') IS NULL
    EXEC sp_executesql N'ALTER TABLE [dbo].[users] ADD [privacySettings] NVARCHAR(max) NULL;';
IF COL_LENGTH(N'dbo.users', N'notificationSettings') IS NULL
    EXEC sp_executesql N'ALTER TABLE [dbo].[users] ADD [notificationSettings] NVARCHAR(max) NULL;';
IF COL_LENGTH(N'dbo.users', N'lastFreeGachaDate') IS NULL
    EXEC sp_executesql N'ALTER TABLE [dbo].[users] ADD [lastFreeGachaDate] DATETIME2 NULL;';

-- user_stats
IF COL_LENGTH(N'dbo.user_stats', N'totalCoinsSpent') IS NULL
    EXEC sp_executesql N'ALTER TABLE [dbo].[user_stats] ADD [totalCoinsSpent] INT NOT NULL CONSTRAINT [user_stats_totalCoinsSpent_df] DEFAULT 0;';
IF COL_LENGTH(N'dbo.user_stats', N'totalAiEnergySpent') IS NULL
    EXEC sp_executesql N'ALTER TABLE [dbo].[user_stats] ADD [totalAiEnergySpent] INT NOT NULL CONSTRAINT [user_stats_totalAiEnergySpent_df] DEFAULT 0;';

-- vocabularies
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'[dbo].[vocabularies]') AND name = N'englishDesc' AND system_type_id = TYPE_ID(N'text'))
    EXEC sp_executesql N'ALTER TABLE [dbo].[vocabularies] ALTER COLUMN [englishDesc] NVARCHAR(max) NULL;';
IF COL_LENGTH(N'dbo.vocabularies', N'language') IS NULL
    EXEC sp_executesql N'ALTER TABLE [dbo].[vocabularies] ADD [language] NVARCHAR(1000) CONSTRAINT [vocabularies_language_df] DEFAULT N''Tiếng Anh'';';

-- user_progress
IF COL_LENGTH(N'dbo.user_progress', N'updatedAt') IS NULL
    EXEC sp_executesql N'ALTER TABLE [dbo].[user_progress] ADD [updatedAt] DATETIME2 NOT NULL CONSTRAINT [user_progress_updatedAt_df] DEFAULT CURRENT_TIMESTAMP;';

-- quiz_attempts
IF COL_LENGTH(N'dbo.quiz_attempts', N'quizSessionId') IS NULL
    EXEC sp_executesql N'ALTER TABLE [dbo].[quiz_attempts] ADD [quizSessionId] NVARCHAR(1000) NULL;';
IF COL_LENGTH(N'dbo.quiz_attempts', N'updatedAt') IS NULL
    EXEC sp_executesql N'ALTER TABLE [dbo].[quiz_attempts] ADD [updatedAt] DATETIME2 NOT NULL CONSTRAINT [quiz_attempts_updatedAt_df] DEFAULT CURRENT_TIMESTAMP;';
IF COL_LENGTH(N'dbo.quiz_attempts', N'questionsData') IS NULL
    EXEC sp_executesql N'ALTER TABLE [dbo].[quiz_attempts] ADD [questionsData] NVARCHAR(max) NULL;';

-- daily_tasks
IF COL_LENGTH(N'dbo.daily_tasks', N'isProOnly') IS NULL
    EXEC sp_executesql N'ALTER TABLE [dbo].[daily_tasks] ADD [isProOnly] BIT NOT NULL CONSTRAINT [daily_tasks_isProOnly_df] DEFAULT 0;';

-- chat_messages
IF COL_LENGTH(N'dbo.chat_messages', N'messageType') IS NULL
    EXEC sp_executesql N'ALTER TABLE [dbo].[chat_messages] ADD [messageType] NVARCHAR(1000) NOT NULL CONSTRAINT [chat_messages_messageType_df] DEFAULT N''TEXT'';';
IF COL_LENGTH(N'dbo.chat_messages', N'fileUrl') IS NULL
    EXEC sp_executesql N'ALTER TABLE [dbo].[chat_messages] ADD [fileUrl] NVARCHAR(max) NULL;';

-- chat_groups
IF OBJECT_ID(N'[dbo].[chat_groups_videoId_key]', N'UQ') IS NOT NULL
    EXEC sp_executesql N'ALTER TABLE [dbo].[chat_groups] DROP CONSTRAINT [chat_groups_videoId_key];';
IF COL_LENGTH(N'dbo.chat_groups', N'avatar') IS NULL
    EXEC sp_executesql N'ALTER TABLE [dbo].[chat_groups] ADD [avatar] NVARCHAR(max) NULL;';
IF COL_LENGTH(N'dbo.chat_groups', N'leaderId') IS NULL
    EXEC sp_executesql N'ALTER TABLE [dbo].[chat_groups] ADD [leaderId] NVARCHAR(1000) NULL;';

-- ============================================================================
-- 2. CREATE MISSING TABLES
-- ============================================================================

IF OBJECT_ID(N'[dbo].[favorite_playlists]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[favorite_playlists] (
        [id] INT NOT NULL IDENTITY(1,1),
        [userId] NVARCHAR(1000) NOT NULL,
        [playlistId] NVARCHAR(1000) NOT NULL,
        [title] NVARCHAR(1000),
        [channelTitle] NVARCHAR(1000),
        [thumbnailUrl] NVARCHAR(1000),
        [summaryScore] FLOAT(53) NOT NULL CONSTRAINT [favorite_playlists_summaryScore_df] DEFAULT 0,
        [updatedAt] DATETIME2 NOT NULL CONSTRAINT [favorite_playlists_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
        [totalVideos] INT NOT NULL CONSTRAINT [favorite_playlists_totalVideos_df] DEFAULT 0,
        [videoIds] NVARCHAR(1000) NOT NULL CONSTRAINT [favorite_playlists_videoIds_df] DEFAULT '',
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [favorite_playlists_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [favorite_playlists_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [favorite_playlists_userId_playlistId_key] UNIQUE NONCLUSTERED ([userId],[playlistId])
    );
END;

IF OBJECT_ID(N'[dbo].[quiz_sessions]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[quiz_sessions] (
        [id] NVARCHAR(1000) NOT NULL,
        [userId] NVARCHAR(1000) NOT NULL,
        [videoId] INT,
        [youtubeVideoId] NVARCHAR(100) NOT NULL,
        [status] NVARCHAR(1000) NOT NULL CONSTRAINT [quiz_sessions_status_df] DEFAULT 'ACTIVE',
        [mode] NVARCHAR(1000) NOT NULL CONSTRAINT [quiz_sessions_mode_df] DEFAULT 'STANDARD',
        [targetCount] INT NOT NULL CONSTRAINT [quiz_sessions_targetCount_df] DEFAULT 5,
        [currentDifficulty] INT NOT NULL CONSTRAINT [quiz_sessions_currentDifficulty_df] DEFAULT 2,
        [questionsJson] NVARCHAR(max) NOT NULL CONSTRAINT [quiz_sessions_questionsJson_df] DEFAULT '[]',
        [verifiedAnswersJson] NVARCHAR(max) NOT NULL CONSTRAINT [quiz_sessions_verifiedAnswersJson_df] DEFAULT '[]',
        [correctCount] INT NOT NULL CONSTRAINT [quiz_sessions_correctCount_df] DEFAULT 0,
        [version] INT NOT NULL CONSTRAINT [quiz_sessions_version_df] DEFAULT 0,
        [expiresAt] DATETIME2 NOT NULL,
        [submittedAt] DATETIME2,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [quiz_sessions_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        [updatedAt] DATETIME2 NOT NULL,
        CONSTRAINT [quiz_sessions_pkey] PRIMARY KEY CLUSTERED ([id])
    );
END;

IF OBJECT_ID(N'[dbo].[verification_codes]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[verification_codes] (
        [id] INT NOT NULL IDENTITY(1,1),
        [email] NVARCHAR(1000) NOT NULL,
        [code] NVARCHAR(1000) NOT NULL,
        [expiresAt] DATETIME2 NOT NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [verification_codes_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [verification_codes_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [verification_codes_email_code_key] UNIQUE NONCLUSTERED ([email],[code])
    );
END;

IF OBJECT_ID(N'[dbo].[daily_stats]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[daily_stats] (
        [id] INT NOT NULL IDENTITY(1,1),
        [userId] NVARCHAR(1000) NOT NULL,
        [date] DATE NOT NULL,
        [xpGained] INT NOT NULL CONSTRAINT [daily_stats_xpGained_df] DEFAULT 0,
        [studySeconds] INT NOT NULL CONSTRAINT [daily_stats_studySeconds_df] DEFAULT 0,
        [correctAnswers] INT NOT NULL CONSTRAINT [daily_stats_correctAnswers_df] DEFAULT 0,
        [quizAttempts] INT NOT NULL CONSTRAINT [daily_stats_quizAttempts_df] DEFAULT 0,
        CONSTRAINT [daily_stats_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [daily_stats_userId_date_key] UNIQUE NONCLUSTERED ([userId],[date])
    );
END;

IF OBJECT_ID(N'[dbo].[FilterKeyword]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[FilterKeyword] (
        [id] INT NOT NULL IDENTITY(1,1),
        [word] NVARCHAR(1000) NOT NULL,
        [type] NVARCHAR(1000) NOT NULL,
        [isActive] BIT NOT NULL CONSTRAINT [FilterKeyword_isActive_df] DEFAULT 1,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [FilterKeyword_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        [updatedAt] DATETIME2 NOT NULL,
        CONSTRAINT [FilterKeyword_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [FilterKeyword_word_key] UNIQUE NONCLUSTERED ([word])
    );
END;

IF OBJECT_ID(N'[dbo].[ModeratedVideo]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[ModeratedVideo] (
        [id] INT NOT NULL IDENTITY(1,1),
        [videoId] NVARCHAR(1000) NOT NULL,
        [title] NVARCHAR(1000),
        [channelName] NVARCHAR(1000),
        [status] NVARCHAR(1000) NOT NULL,
        [reason] NVARCHAR(1000),
        [moderatedBy] NVARCHAR(1000),
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [ModeratedVideo_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        [updatedAt] DATETIME2 NOT NULL,
        CONSTRAINT [ModeratedVideo_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [ModeratedVideo_videoId_key] UNIQUE NONCLUSTERED ([videoId])
    );
END;

IF OBJECT_ID(N'[dbo].[ReportedVideo]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[ReportedVideo] (
        [id] INT NOT NULL IDENTITY(1,1),
        [videoId] NVARCHAR(1000) NOT NULL,
        [title] NVARCHAR(1000) NOT NULL,
        [channelName] NVARCHAR(1000),
        [reason] NVARCHAR(1000) NOT NULL,
        [reportedBy] NVARCHAR(1000) NOT NULL,
        [status] NVARCHAR(1000) NOT NULL CONSTRAINT [ReportedVideo_status_df] DEFAULT 'PENDING',
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [ReportedVideo_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        [updatedAt] DATETIME2 NOT NULL,
        CONSTRAINT [ReportedVideo_pkey] PRIMARY KEY CLUSTERED ([id])
    );
END;

IF OBJECT_ID(N'[dbo].[Feedback]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[Feedback] (
        [id] INT NOT NULL IDENTITY(1,1),
        [userId] NVARCHAR(1000),
        [userName] NVARCHAR(1000),
        [content] TEXT NOT NULL,
        [status] NVARCHAR(1000) NOT NULL CONSTRAINT [Feedback_status_df] DEFAULT 'NEW',
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [Feedback_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [Feedback_pkey] PRIMARY KEY CLUSTERED ([id])
    );
END;

IF OBJECT_ID(N'[dbo].[InterestTag]', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[InterestTag] (
        [id] INT NOT NULL IDENTITY(1,1),
        [name] NVARCHAR(1000) NOT NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [InterestTag_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [InterestTag_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [InterestTag_name_key] UNIQUE NONCLUSTERED ([name])
    );
END;

-- ============================================================================
-- 3. ORPHAN CLEANUP & FOREIGN KEYS
-- ============================================================================

IF OBJECT_ID(N'[dbo].[favorite_videos_userId_fkey]', N'F') IS NULL
BEGIN
    EXEC sp_executesql N'
        IF EXISTS (
            SELECT 1 FROM [dbo].[favorite_videos] AS fv
            WHERE NOT EXISTS (SELECT 1 FROM [dbo].[users] AS u WHERE u.[id] = fv.[userId])
        )
        BEGIN
            THROW 51001, N''Found orphan records in dbo.favorite_videos; aborting before creating FK.'', 1;
        END;
    ';
    EXEC sp_executesql N'ALTER TABLE [dbo].[favorite_videos] ADD CONSTRAINT [favorite_videos_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[users]([id]) ON DELETE CASCADE ON UPDATE CASCADE;';
END;

IF OBJECT_ID(N'[dbo].[favorite_playlists_userId_fkey]', N'F') IS NULL
BEGIN
    EXEC sp_executesql N'
        IF EXISTS (
            SELECT 1 FROM [dbo].[favorite_playlists] AS fp
            WHERE NOT EXISTS (SELECT 1 FROM [dbo].[users] AS u WHERE u.[id] = fp.[userId])
        )
        BEGIN
            THROW 51002, N''Found orphan records in dbo.favorite_playlists; aborting before creating FK.'', 1;
        END;
    ';
    EXEC sp_executesql N'ALTER TABLE [dbo].[favorite_playlists] ADD CONSTRAINT [favorite_playlists_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[users]([id]) ON DELETE CASCADE ON UPDATE CASCADE;';
END;

IF OBJECT_ID(N'[dbo].[quiz_attempts_quizSessionId_fkey]', N'F') IS NULL
    EXEC sp_executesql N'ALTER TABLE [dbo].[quiz_attempts] ADD CONSTRAINT [quiz_attempts_quizSessionId_fkey] FOREIGN KEY ([quizSessionId]) REFERENCES [dbo].[quiz_sessions]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;';

IF OBJECT_ID(N'[dbo].[quiz_sessions_userId_fkey]', N'F') IS NULL
    EXEC sp_executesql N'ALTER TABLE [dbo].[quiz_sessions] ADD CONSTRAINT [quiz_sessions_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[users]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;';

IF OBJECT_ID(N'[dbo].[quiz_sessions_videoId_fkey]', N'F') IS NULL
    EXEC sp_executesql N'ALTER TABLE [dbo].[quiz_sessions] ADD CONSTRAINT [quiz_sessions_videoId_fkey] FOREIGN KEY ([videoId]) REFERENCES [dbo].[videos]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;';

IF OBJECT_ID(N'[dbo].[daily_stats_userId_fkey]', N'F') IS NULL
    EXEC sp_executesql N'ALTER TABLE [dbo].[daily_stats] ADD CONSTRAINT [daily_stats_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[users]([id]) ON DELETE CASCADE ON UPDATE CASCADE;';

-- ============================================================================
-- 4. PERFORMANCE INDEXES
-- ============================================================================

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'favorite_videos_userId_idx' AND object_id = OBJECT_ID(N'[dbo].[favorite_videos]'))
    EXEC sp_executesql N'CREATE NONCLUSTERED INDEX [favorite_videos_userId_idx] ON [dbo].[favorite_videos]([userId]);';

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'favorite_playlists_userId_idx' AND object_id = OBJECT_ID(N'[dbo].[favorite_playlists]'))
    EXEC sp_executesql N'CREATE NONCLUSTERED INDEX [favorite_playlists_userId_idx] ON [dbo].[favorite_playlists]([userId]);';

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'wiki_quiz_attempts_userId_idx' AND object_id = OBJECT_ID(N'[dbo].[wiki_quiz_attempts]'))
    EXEC sp_executesql N'CREATE NONCLUSTERED INDEX [wiki_quiz_attempts_userId_idx] ON [dbo].[wiki_quiz_attempts]([userId]);';

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'wiki_quiz_attempts_cardId_idx' AND object_id = OBJECT_ID(N'[dbo].[wiki_quiz_attempts]'))
    EXEC sp_executesql N'CREATE NONCLUSTERED INDEX [wiki_quiz_attempts_cardId_idx] ON [dbo].[wiki_quiz_attempts]([cardId]);';

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'quiz_attempts_userId_idx' AND object_id = OBJECT_ID(N'[dbo].[quiz_attempts]'))
    EXEC sp_executesql N'CREATE NONCLUSTERED INDEX [quiz_attempts_userId_idx] ON [dbo].[quiz_attempts]([userId]);';

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'quiz_attempts_videoId_idx' AND object_id = OBJECT_ID(N'[dbo].[quiz_attempts]'))
    EXEC sp_executesql N'CREATE NONCLUSTERED INDEX [quiz_attempts_videoId_idx] ON [dbo].[quiz_attempts]([videoId]);';

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'quiz_attempts_quizSessionId_idx' AND object_id = OBJECT_ID(N'[dbo].[quiz_attempts]'))
    EXEC sp_executesql N'CREATE NONCLUSTERED INDEX [quiz_attempts_quizSessionId_idx] ON [dbo].[quiz_attempts]([quizSessionId]);';

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'quiz_sessions_userId_idx' AND object_id = OBJECT_ID(N'[dbo].[quiz_sessions]'))
    EXEC sp_executesql N'CREATE NONCLUSTERED INDEX [quiz_sessions_userId_idx] ON [dbo].[quiz_sessions]([userId]);';

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'quiz_sessions_videoId_idx' AND object_id = OBJECT_ID(N'[dbo].[quiz_sessions]'))
    EXEC sp_executesql N'CREATE NONCLUSTERED INDEX [quiz_sessions_videoId_idx] ON [dbo].[quiz_sessions]([videoId]);';

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'quiz_sessions_status_idx' AND object_id = OBJECT_ID(N'[dbo].[quiz_sessions]'))
    EXEC sp_executesql N'CREATE NONCLUSTERED INDEX [quiz_sessions_status_idx] ON [dbo].[quiz_sessions]([status]);';

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'quiz_sessions_expiresAt_idx' AND object_id = OBJECT_ID(N'[dbo].[quiz_sessions]'))
    EXEC sp_executesql N'CREATE NONCLUSTERED INDEX [quiz_sessions_expiresAt_idx] ON [dbo].[quiz_sessions]([expiresAt]);';

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'chat_messages_senderId_idx' AND object_id = OBJECT_ID(N'[dbo].[chat_messages]'))
    EXEC sp_executesql N'CREATE NONCLUSTERED INDEX [chat_messages_senderId_idx] ON [dbo].[chat_messages]([senderId]);';

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'chat_messages_receiverId_idx' AND object_id = OBJECT_ID(N'[dbo].[chat_messages]'))
    EXEC sp_executesql N'CREATE NONCLUSTERED INDEX [chat_messages_receiverId_idx] ON [dbo].[chat_messages]([receiverId]);';

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'chat_messages_groupId_idx' AND object_id = OBJECT_ID(N'[dbo].[chat_messages]'))
    EXEC sp_executesql N'CREATE NONCLUSTERED INDEX [chat_messages_groupId_idx] ON [dbo].[chat_messages]([groupId]);';

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'chat_messages_createdAt_idx' AND object_id = OBJECT_ID(N'[dbo].[chat_messages]'))
    EXEC sp_executesql N'CREATE NONCLUSTERED INDEX [chat_messages_createdAt_idx] ON [dbo].[chat_messages]([createdAt]);';

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'orders_userId_idx' AND object_id = OBJECT_ID(N'[dbo].[orders]'))
    EXEC sp_executesql N'CREATE NONCLUSTERED INDEX [orders_userId_idx] ON [dbo].[orders]([userId]);';

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'orders_status_idx' AND object_id = OBJECT_ID(N'[dbo].[orders]'))
    EXEC sp_executesql N'CREATE NONCLUSTERED INDEX [orders_status_idx] ON [dbo].[orders]([status]);';

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'orders_createdAt_idx' AND object_id = OBJECT_ID(N'[dbo].[orders]'))
    EXEC sp_executesql N'CREATE NONCLUSTERED INDEX [orders_createdAt_idx] ON [dbo].[orders]([createdAt]);';

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'coin_transactions_userId_idx' AND object_id = OBJECT_ID(N'[dbo].[coin_transactions]'))
    EXEC sp_executesql N'CREATE NONCLUSTERED INDEX [coin_transactions_userId_idx] ON [dbo].[coin_transactions]([userId]);';

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'coin_transactions_createdAt_idx' AND object_id = OBJECT_ID(N'[dbo].[coin_transactions]'))
    EXEC sp_executesql N'CREATE NONCLUSTERED INDEX [coin_transactions_createdAt_idx] ON [dbo].[coin_transactions]([createdAt]);';

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'daily_stats_date_idx' AND object_id = OBJECT_ID(N'[dbo].[daily_stats]'))
    EXEC sp_executesql N'CREATE NONCLUSTERED INDEX [daily_stats_date_idx] ON [dbo].[daily_stats]([date]);';

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
