class AdaptiveTopicItem {
  final int topicId;
  final String name;
  final String? category;
  final double masteryScore;
  final String status; // NEW, WEAK, LEARNING, MASTERED
  final int attemptsCount;
  final int correctCount;
  final double correctRate;
  final int sessionsCount;
  final DateTime? lastPracticedAt;

  const AdaptiveTopicItem({
    required this.topicId,
    required this.name,
    this.category,
    required this.masteryScore,
    required this.status,
    required this.attemptsCount,
    required this.correctCount,
    required this.correctRate,
    required this.sessionsCount,
    this.lastPracticedAt,
  });

  factory AdaptiveTopicItem.fromJson(Map<String, dynamic> json) {
    return AdaptiveTopicItem(
      topicId: (json['topicId'] as num?)?.toInt() ?? 0,
      name: json['name']?.toString() ?? '',
      category: json['category']?.toString(),
      masteryScore: (json['masteryScore'] as num?)?.toDouble() ?? 0,
      status: json['status']?.toString() ?? 'NEW',
      attemptsCount: (json['attemptsCount'] as num?)?.toInt() ?? 0,
      correctCount: (json['correctCount'] as num?)?.toInt() ?? 0,
      correctRate: (json['correctRate'] as num?)?.toDouble() ?? 0,
      sessionsCount: (json['sessionsCount'] as num?)?.toInt() ?? 0,
      lastPracticedAt: json['lastPracticedAt'] != null
          ? DateTime.tryParse(json['lastPracticedAt'].toString())
          : null,
    );
  }
}

class AdaptiveTopicChange {
  final int topicId;
  final String name;
  final double scoreBefore;
  final double scoreAfter;
  final double delta;
  final String status;

  const AdaptiveTopicChange({
    required this.topicId,
    required this.name,
    required this.scoreBefore,
    required this.scoreAfter,
    required this.delta,
    required this.status,
  });

  factory AdaptiveTopicChange.fromJson(Map<String, dynamic> json) {
    return AdaptiveTopicChange(
      topicId: (json['topicId'] as num?)?.toInt() ?? 0,
      name: json['name']?.toString() ?? '',
      scoreBefore: (json['scoreBefore'] as num?)?.toDouble() ?? 0,
      scoreAfter: (json['scoreAfter'] as num?)?.toDouble() ?? 0,
      delta: (json['delta'] as num?)?.toDouble() ?? 0,
      status: json['status']?.toString() ?? 'LEARNING',
    );
  }
}

class AdaptiveLastSession {
  final String sessionId;
  final DateTime? at;
  final List<AdaptiveTopicChange> changes;

  const AdaptiveLastSession({
    required this.sessionId,
    this.at,
    required this.changes,
  });

  factory AdaptiveLastSession.fromJson(Map<String, dynamic> json) {
    final rawChanges = (json['changes'] as List?) ?? const [];
    return AdaptiveLastSession(
      sessionId: json['sessionId']?.toString() ?? '',
      at: json['at'] != null ? DateTime.tryParse(json['at'].toString()) : null,
      changes: rawChanges
          .whereType<Map>()
          .map((e) => AdaptiveTopicChange.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
    );
  }
}

class AdaptiveOverview {
  final int totalTopics;
  final int totalAttempts;
  final int totalCorrect;
  final double correctRate;
  final double? averageMastery;
  final Map<String, int> statusCounts;
  final List<AdaptiveTopicItem> weakest;
  final List<AdaptiveTopicItem> strongest;
  final AdaptiveLastSession? lastSession;

  const AdaptiveOverview({
    required this.totalTopics,
    required this.totalAttempts,
    required this.totalCorrect,
    required this.correctRate,
    this.averageMastery,
    required this.statusCounts,
    required this.weakest,
    required this.strongest,
    this.lastSession,
  });

  factory AdaptiveOverview.fromJson(Map<String, dynamic> json) {
    final totals = (json['totals'] as Map?) ?? const {};
    final rawCounts = (json['statusCounts'] as Map?) ?? const {};
    final counts = <String, int>{};
    rawCounts.forEach((k, v) {
      counts[k.toString()] = (v as num?)?.toInt() ?? 0;
    });

    List<AdaptiveTopicItem> parseTopics(dynamic raw) {
      if (raw is! List) return const [];
      return raw
          .whereType<Map>()
          .map((e) => AdaptiveTopicItem.fromJson(Map<String, dynamic>.from(e)))
          .toList();
    }

    return AdaptiveOverview(
      totalTopics: (totals['topics'] as num?)?.toInt() ?? 0,
      totalAttempts: (totals['attempts'] as num?)?.toInt() ?? 0,
      totalCorrect: (totals['correct'] as num?)?.toInt() ?? 0,
      correctRate: (totals['correctRate'] as num?)?.toDouble() ?? 0,
      averageMastery: (totals['averageMastery'] as num?)?.toDouble(),
      statusCounts: counts,
      weakest: parseTopics(json['weakest']),
      strongest: parseTopics(json['strongest']),
      lastSession: json['lastSession'] is Map
          ? AdaptiveLastSession.fromJson(Map<String, dynamic>.from(json['lastSession'] as Map))
          : null,
    );
  }
}

class AdaptiveTopicsPage {
  final List<AdaptiveTopicItem> items;
  final int page;
  final int limit;
  final int total;
  final int totalPages;

  const AdaptiveTopicsPage({
    required this.items,
    required this.page,
    required this.limit,
    required this.total,
    required this.totalPages,
  });

  factory AdaptiveTopicsPage.fromJson(Map<String, dynamic> json) {
    final rawItems = (json['items'] as List?) ?? const [];
    final pag = (json['pagination'] as Map?) ?? const {};
    return AdaptiveTopicsPage(
      items: rawItems
          .whereType<Map>()
          .map((e) => AdaptiveTopicItem.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
      page: (pag['page'] as num?)?.toInt() ?? 1,
      limit: (pag['limit'] as num?)?.toInt() ?? 12,
      total: (pag['total'] as num?)?.toInt() ?? 0,
      totalPages: (pag['totalPages'] as num?)?.toInt() ?? 1,
    );
  }
}

class AdaptiveHistoryPoint {
  final int attempt;
  final double scoreBefore;
  final double scoreAfter;
  final double delta;
  final String status;
  final DateTime? at;

  const AdaptiveHistoryPoint({
    required this.attempt,
    required this.scoreBefore,
    required this.scoreAfter,
    required this.delta,
    required this.status,
    this.at,
  });

  factory AdaptiveHistoryPoint.fromJson(Map<String, dynamic> json) {
    return AdaptiveHistoryPoint(
      attempt: (json['attempt'] as num?)?.toInt() ?? 1,
      scoreBefore: (json['scoreBefore'] as num?)?.toDouble() ?? 0,
      scoreAfter: (json['scoreAfter'] as num?)?.toDouble() ?? 0,
      delta: (json['delta'] as num?)?.toDouble() ?? 0,
      status: json['status']?.toString() ?? 'LEARNING',
      at: json['at'] != null ? DateTime.tryParse(json['at'].toString()) : null,
    );
  }
}

class AdaptiveTopicHistory {
  final int topicId;
  final String topicName;
  final String? category;
  final AdaptiveTopicItem? current;
  final List<AdaptiveHistoryPoint> history;

  const AdaptiveTopicHistory({
    required this.topicId,
    required this.topicName,
    this.category,
    this.current,
    required this.history,
  });

  factory AdaptiveTopicHistory.fromJson(Map<String, dynamic> json) {
    final topic = (json['topic'] as Map?) ?? const {};
    final rawHistory = (json['history'] as List?) ?? const [];
    return AdaptiveTopicHistory(
      topicId: (topic['topicId'] as num?)?.toInt() ?? 0,
      topicName: topic['name']?.toString() ?? '',
      category: topic['category']?.toString(),
      current: json['current'] is Map
          ? AdaptiveTopicItem.fromJson(Map<String, dynamic>.from(json['current'] as Map))
          : null,
      history: rawHistory
          .whereType<Map>()
          .map((e) => AdaptiveHistoryPoint.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
    );
  }
}

class RecommendedVideoItem {
  final String kind; // REVIEW_VIDEO, NEW_VIDEO, EXTERNAL_VIDEO
  final String youtubeId;
  final String title;
  final String? channelName;
  final String thumbnailUrl;
  final String reason;
  final int topicQuestionCount;
  final int wrongCount;
  final String? playlistId;
  final String? playlistTitle;

  const RecommendedVideoItem({
    required this.kind,
    required this.youtubeId,
    required this.title,
    this.channelName,
    required this.thumbnailUrl,
    required this.reason,
    required this.topicQuestionCount,
    required this.wrongCount,
    this.playlistId,
    this.playlistTitle,
  });

  factory RecommendedVideoItem.fromJson(Map<String, dynamic> json) {
    return RecommendedVideoItem(
      kind: json['kind']?.toString() ?? 'NEW_VIDEO',
      youtubeId: json['youtubeId']?.toString() ?? '',
      title: json['title']?.toString() ?? '',
      channelName: json['channelName']?.toString(),
      thumbnailUrl: json['thumbnailUrl']?.toString() ?? '',
      reason: json['reason']?.toString() ?? '',
      topicQuestionCount: (json['topicQuestionCount'] as num?)?.toInt() ?? 0,
      wrongCount: (json['wrongCount'] as num?)?.toInt() ?? 0,
      playlistId: json['playlistId']?.toString(),
      playlistTitle: json['playlistTitle']?.toString(),
    );
  }
}

class TopicRecommendationItem {
  final int topicId;
  final String name;
  final String? category;
  final double masteryScore;
  final String status;
  final String reason;
  final bool needsSpacedReview;
  final int? daysSinceLastPractice;
  final List<RecommendedVideoItem> videos;

  const TopicRecommendationItem({
    required this.topicId,
    required this.name,
    this.category,
    required this.masteryScore,
    required this.status,
    required this.reason,
    required this.needsSpacedReview,
    this.daysSinceLastPractice,
    required this.videos,
  });

  factory TopicRecommendationItem.fromJson(Map<String, dynamic> json) {
    final rawVideos = (json['videos'] as List?) ?? const [];
    return TopicRecommendationItem(
      topicId: (json['topicId'] as num?)?.toInt() ?? 0,
      name: json['name']?.toString() ?? '',
      category: json['category']?.toString(),
      masteryScore: (json['masteryScore'] as num?)?.toDouble() ?? 0,
      status: json['status']?.toString() ?? 'LEARNING',
      reason: json['reason']?.toString() ?? '',
      needsSpacedReview: json['needsSpacedReview'] == true,
      daysSinceLastPractice: (json['daysSinceLastPractice'] as num?)?.toInt(),
      videos: rawVideos
          .whereType<Map>()
          .map((e) => RecommendedVideoItem.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
    );
  }
}

class AdaptiveInsightFocus {
  final String topic;
  final String advice;

  const AdaptiveInsightFocus({required this.topic, required this.advice});

  factory AdaptiveInsightFocus.fromJson(Map<String, dynamic> json) {
    return AdaptiveInsightFocus(
      topic: json['topic']?.toString() ?? '',
      advice: json['advice']?.toString() ?? '',
    );
  }
}

class AdaptiveInsightData {
  final String status; // READY | INSUFFICIENT_DATA
  final String? source; // AI | RULES
  final bool cached;
  final bool stale;
  final DateTime? generatedAt;
  final String summary;
  final List<String> strengths;
  final List<AdaptiveInsightFocus> focus;
  final List<String> nextSteps;

  const AdaptiveInsightData({
    required this.status,
    this.source,
    this.cached = false,
    this.stale = false,
    this.generatedAt,
    this.summary = '',
    this.strengths = const [],
    this.focus = const [],
    this.nextSteps = const [],
  });

  bool get isReady => status == 'READY';

  factory AdaptiveInsightData.fromJson(Map<String, dynamic> json) {
    final status = json['status']?.toString() ?? 'INSUFFICIENT_DATA';
    if (status != 'READY') {
      return AdaptiveInsightData(status: status);
    }
    final insight = (json['insight'] as Map?) ?? const {};
    return AdaptiveInsightData(
      status: status,
      source: json['source']?.toString(),
      cached: json['cached'] == true,
      stale: json['stale'] == true,
      generatedAt: json['generatedAt'] != null
          ? DateTime.tryParse(json['generatedAt'].toString())
          : null,
      summary: insight['summary']?.toString() ?? '',
      strengths: ((insight['strengths'] as List?) ?? const []).map((e) => e.toString()).toList(),
      focus: ((insight['focus'] as List?) ?? const [])
          .whereType<Map>()
          .map((e) => AdaptiveInsightFocus.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
      nextSteps: ((insight['nextSteps'] as List?) ?? const []).map((e) => e.toString()).toList(),
    );
  }
}

class AdaptivePracticeQuestion {
  final int questionId;
  final String questionText;
  final List<String> options;
  final int? topicId;
  final String? topicName;
  final int difficulty;

  const AdaptivePracticeQuestion({
    required this.questionId,
    required this.questionText,
    required this.options,
    this.topicId,
    this.topicName,
    required this.difficulty,
  });

  factory AdaptivePracticeQuestion.fromJson(Map<String, dynamic> json) {
    return AdaptivePracticeQuestion(
      questionId: (json['questionId'] as num?)?.toInt() ?? 0,
      questionText: json['questionText']?.toString() ?? '',
      options: ((json['options'] as List?) ?? const []).map((e) => e.toString()).toList(),
      topicId: (json['topicId'] as num?)?.toInt(),
      topicName: json['topicName']?.toString(),
      difficulty: (json['difficulty'] as num?)?.toInt() ?? 1,
    );
  }
}

class AdaptivePracticeSet {
  final String practiceToken;
  final String expiresAt;
  final List<({int topicId, String name})> topics;
  final List<AdaptivePracticeQuestion> questions;
  final int freshCount;
  final int previouslyWrongCount;
  final int reviewCount;

  const AdaptivePracticeSet({
    required this.practiceToken,
    required this.expiresAt,
    required this.topics,
    required this.questions,
    required this.freshCount,
    required this.previouslyWrongCount,
    required this.reviewCount,
  });

  factory AdaptivePracticeSet.fromJson(Map<String, dynamic> json) {
    final comp = (json['composition'] as Map?) ?? const {};
    final rawTopics = (json['topics'] as List?) ?? const [];
    final rawQuestions = (json['questions'] as List?) ?? const [];
    return AdaptivePracticeSet(
      practiceToken: json['practiceToken']?.toString() ?? '',
      expiresAt: json['expiresAt']?.toString() ?? '',
      topics: rawTopics.whereType<Map>().map((t) {
        return (
          topicId: (t['topicId'] as num?)?.toInt() ?? 0,
          name: t['name']?.toString() ?? '',
        );
      }).toList(),
      questions: rawQuestions
          .whereType<Map>()
          .map((q) => AdaptivePracticeQuestion.fromJson(Map<String, dynamic>.from(q)))
          .toList(),
      freshCount: (comp['fresh'] as num?)?.toInt() ?? 0,
      previouslyWrongCount: (comp['previouslyWrong'] as num?)?.toInt() ?? 0,
      reviewCount: (comp['review'] as num?)?.toInt() ?? 0,
    );
  }
}

class AdaptivePracticeResultItem {
  final int questionId;
  final String questionText;
  final List<String> options;
  final String? topicName;
  final int? selectedIndex;
  final int correctIndex;
  final bool isCorrect;
  final String? explanation;

  const AdaptivePracticeResultItem({
    required this.questionId,
    required this.questionText,
    required this.options,
    this.topicName,
    this.selectedIndex,
    required this.correctIndex,
    required this.isCorrect,
    this.explanation,
  });

  factory AdaptivePracticeResultItem.fromJson(Map<String, dynamic> json) {
    return AdaptivePracticeResultItem(
      questionId: (json['questionId'] as num?)?.toInt() ?? 0,
      questionText: json['questionText']?.toString() ?? '',
      options: ((json['options'] as List?) ?? const []).map((e) => e.toString()).toList(),
      topicName: json['topicName']?.toString(),
      selectedIndex: (json['selectedIndex'] as num?)?.toInt(),
      correctIndex: (json['correctIndex'] as num?)?.toInt() ?? 0,
      isCorrect: json['isCorrect'] == true,
      explanation: json['explanation']?.toString(),
    );
  }
}

class AdaptivePracticeResult {
  final String sessionId;
  final int correctCount;
  final int totalQuestions;
  final double scorePercent;
  final List<AdaptivePracticeResultItem> results;
  final List<AdaptiveTopicChange> changes;
  final bool alreadySubmitted;

  const AdaptivePracticeResult({
    required this.sessionId,
    required this.correctCount,
    required this.totalQuestions,
    required this.scorePercent,
    required this.results,
    required this.changes,
    required this.alreadySubmitted,
  });

  factory AdaptivePracticeResult.fromJson(Map<String, dynamic> json) {
    final rawResults = (json['results'] as List?) ?? const [];
    final rawChanges = (json['changes'] as List?) ?? const [];
    return AdaptivePracticeResult(
      sessionId: json['sessionId']?.toString() ?? '',
      correctCount: (json['correctCount'] as num?)?.toInt() ?? 0,
      totalQuestions: (json['totalQuestions'] as num?)?.toInt() ?? 0,
      scorePercent: (json['scorePercent'] as num?)?.toDouble() ?? 0,
      results: rawResults
          .whereType<Map>()
          .map((e) => AdaptivePracticeResultItem.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
      changes: rawChanges
          .whereType<Map>()
          .map((e) => AdaptiveTopicChange.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
      alreadySubmitted: json['alreadySubmitted'] == true,
    );
  }
}
