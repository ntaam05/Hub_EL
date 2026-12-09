import 'package:equatable/equatable.dart';

enum MasteryStatus {
  mastered('MASTERED'),
  learning('LEARNING'),
  weak('WEAK'),
  fresh('NEW');

  final String code;
  const MasteryStatus(this.code);

  static MasteryStatus fromCode(String? code) {
    for (final status in MasteryStatus.values) {
      if (status.code == code) return status;
    }
    return MasteryStatus.fresh;
  }
}

enum TopicSort {
  recent('recent', 'Học gần nhất'),
  scoreAsc('score_asc', 'Điểm thấp → cao'),
  scoreDesc('score_desc', 'Điểm cao → thấp');

  final String code;
  final String label;
  const TopicSort(this.code, this.label);
}

enum RecommendedVideoKind {
  review('REVIEW_VIDEO'),
  fresh('NEW_VIDEO'),
  external('EXTERNAL_VIDEO');

  final String code;
  const RecommendedVideoKind(this.code);

  static RecommendedVideoKind fromCode(String? code) {
    for (final kind in RecommendedVideoKind.values) {
      if (kind.code == code) return kind;
    }
    return RecommendedVideoKind.fresh;
  }
}

class TopicMastery extends Equatable {
  final int topicId;
  final String name;
  final String? category;
  final double masteryScore;
  final MasteryStatus status;
  final int attemptsCount;
  final int correctCount;
  final double correctRate;
  final int sessionsCount;
  final DateTime? lastPracticedAt;

  const TopicMastery({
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

  @override
  List<Object?> get props => [topicId, masteryScore, status, attemptsCount, lastPracticedAt];
}

class ScoreChange extends Equatable {
  final int topicId;
  final String name;
  final double scoreBefore;
  final double scoreAfter;
  final MasteryStatus status;

  const ScoreChange({
    required this.topicId,
    required this.name,
    required this.scoreBefore,
    required this.scoreAfter,
    required this.status,
  });

  double get delta => scoreAfter - scoreBefore;

  @override
  List<Object?> get props => [topicId, scoreBefore, scoreAfter, status];
}

class AdaptiveOverview extends Equatable {
  final int topicCount;
  final int attempts;
  final int correct;
  final double correctRate;
  final double? averageMastery;
  final Map<MasteryStatus, int> statusCounts;
  final List<TopicMastery> weakest;
  final List<TopicMastery> strongest;
  final DateTime? lastSessionAt;
  final List<ScoreChange> lastSessionChanges;

  const AdaptiveOverview({
    required this.topicCount,
    required this.attempts,
    required this.correct,
    required this.correctRate,
    this.averageMastery,
    required this.statusCounts,
    required this.weakest,
    required this.strongest,
    this.lastSessionAt,
    required this.lastSessionChanges,
  });

  int countOf(MasteryStatus status) => statusCounts[status] ?? 0;

  bool get isEmpty => topicCount == 0;

  bool get canPractice => countOf(MasteryStatus.weak) + countOf(MasteryStatus.learning) > 0;

  @override
  List<Object?> get props => [topicCount, attempts, correct, averageMastery, statusCounts, weakest, strongest, lastSessionAt];
}

class TopicPage extends Equatable {
  final List<TopicMastery> items;
  final int page;
  final int totalPages;
  final int total;

  const TopicPage({
    required this.items,
    required this.page,
    required this.totalPages,
    required this.total,
  });

  bool get hasMore => page < totalPages;

  @override
  List<Object?> get props => [items, page, totalPages, total];
}

class HistoryPoint extends Equatable {
  final int attempt;
  final double scoreBefore;
  final double scoreAfter;
  final MasteryStatus status;
  final DateTime? at;

  const HistoryPoint({
    required this.attempt,
    required this.scoreBefore,
    required this.scoreAfter,
    required this.status,
    this.at,
  });

  double get delta => scoreAfter - scoreBefore;

  @override
  List<Object?> get props => [attempt, scoreBefore, scoreAfter, status, at];
}

class TopicHistory extends Equatable {
  final int topicId;
  final String name;
  final String? category;
  final TopicMastery? current;
  final List<HistoryPoint> points;

  const TopicHistory({
    required this.topicId,
    required this.name,
    this.category,
    this.current,
    required this.points,
  });

  @override
  List<Object?> get props => [topicId, current, points];
}

class RecommendedVideo extends Equatable {
  final RecommendedVideoKind kind;
  final String youtubeId;
  final String title;
  final String? channelName;
  final String? thumbnailUrl;
  final String reason;

  const RecommendedVideo({
    required this.kind,
    required this.youtubeId,
    required this.title,
    this.channelName,
    this.thumbnailUrl,
    required this.reason,
  });

  @override
  List<Object?> get props => [kind, youtubeId];
}

class TopicRecommendation extends Equatable {
  final int topicId;
  final String name;
  final double masteryScore;
  final MasteryStatus status;
  final String reason;
  final List<RecommendedVideo> videos;

  const TopicRecommendation({
    required this.topicId,
    required this.name,
    required this.masteryScore,
    required this.status,
    required this.reason,
    required this.videos,
  });

  @override
  List<Object?> get props => [topicId, masteryScore, status, videos];
}

class InsightFocus extends Equatable {
  final String topic;
  final String advice;

  const InsightFocus({required this.topic, required this.advice});

  @override
  List<Object?> get props => [topic, advice];
}

class LearningInsight extends Equatable {
  final bool fromAi;
  final bool stale;
  final String summary;
  final List<String> strengths;
  final List<InsightFocus> focus;
  final List<String> nextSteps;

  const LearningInsight({
    required this.fromAi,
    required this.stale,
    required this.summary,
    required this.strengths,
    required this.focus,
    required this.nextSteps,
  });

  @override
  List<Object?> get props => [fromAi, stale, summary, strengths, focus, nextSteps];
}

class PracticeTopic extends Equatable {
  final int topicId;
  final String name;

  const PracticeTopic({required this.topicId, required this.name});

  @override
  List<Object?> get props => [topicId, name];
}

class PracticeQuestion extends Equatable {
  final int questionId;
  final String questionText;
  final List<String> options;
  final String topicName;
  final int difficulty;

  const PracticeQuestion({
    required this.questionId,
    required this.questionText,
    required this.options,
    required this.topicName,
    required this.difficulty,
  });

  @override
  List<Object?> get props => [questionId];
}

class PracticeSet extends Equatable {
  final String practiceToken;
  final DateTime? expiresAt;
  final List<PracticeTopic> topics;
  final List<PracticeQuestion> questions;

  const PracticeSet({
    required this.practiceToken,
    this.expiresAt,
    required this.topics,
    required this.questions,
  });

  @override
  List<Object?> get props => [practiceToken];
}

class PracticeAnswer {
  final int questionId;
  final int? selectedIndex;

  const PracticeAnswer({required this.questionId, this.selectedIndex});

  Map<String, dynamic> toJson() => {
        'questionId': questionId,
        'selectedIndex': selectedIndex,
      };
}

class PracticeQuestionResult extends Equatable {
  final int questionId;
  final String questionText;
  final List<String> options;
  final String topicName;
  final int? selectedIndex;
  final int correctIndex;
  final bool isCorrect;
  final String? explanation;

  const PracticeQuestionResult({
    required this.questionId,
    required this.questionText,
    required this.options,
    required this.topicName,
    this.selectedIndex,
    required this.correctIndex,
    required this.isCorrect,
    this.explanation,
  });

  @override
  List<Object?> get props => [questionId, selectedIndex, correctIndex, isCorrect];
}

class PracticeChange extends Equatable {
  final int topicId;
  final String name;
  final double scoreBefore;
  final double scoreAfter;
  final MasteryStatus statusBefore;
  final MasteryStatus statusAfter;
  final int answered;
  final int correct;

  const PracticeChange({
    required this.topicId,
    required this.name,
    required this.scoreBefore,
    required this.scoreAfter,
    required this.statusBefore,
    required this.statusAfter,
    required this.answered,
    required this.correct,
  });

  double get delta => scoreAfter - scoreBefore;

  @override
  List<Object?> get props => [topicId, scoreBefore, scoreAfter, statusAfter];
}

class PracticeResult extends Equatable {
  final int correctCount;
  final int totalQuestions;
  final double scorePercent;
  final bool alreadySubmitted;
  final List<PracticeQuestionResult> results;
  final List<PracticeChange> changes;

  const PracticeResult({
    required this.correctCount,
    required this.totalQuestions,
    required this.scorePercent,
    required this.alreadySubmitted,
    required this.results,
    required this.changes,
  });

  @override
  List<Object?> get props => [correctCount, totalQuestions, scorePercent, alreadySubmitted, results, changes];
}
