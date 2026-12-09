import 'package:equatable/equatable.dart';

enum LessonAnswerMode { choice, text }

class WikiCardMeta extends Equatable {
  final int cardId;
  final String title;
  final String rarity;
  final String? imageUrl;
  final int totalStars;
  final int currentStar;
  final bool isCompleted;
  final bool hasLesson;
  final String? version;

  const WikiCardMeta({
    required this.cardId,
    required this.title,
    required this.rarity,
    this.imageUrl,
    required this.totalStars,
    required this.currentStar,
    required this.isCompleted,
    required this.hasLesson,
    this.version,
  });

  Map<String, dynamic> toJson() => {
        'cardId': cardId,
        'title': title,
        'rarity': rarity,
        'imageUrl': imageUrl,
        'totalStars': totalStars,
        'currentStar': currentStar,
        'isCompleted': isCompleted,
        'hasLesson': hasLesson,
        'version': version,
      };

  @override
  List<Object?> get props => [cardId, version, hasLesson, currentStar];
}

class OfflineManifest extends Equatable {
  final DateTime? generatedAt;
  final List<WikiCardMeta> wikiCards;
  final int vocabularyCount;
  final String? vocabularyVersion;
  final bool practiceAvailable;

  const OfflineManifest({
    this.generatedAt,
    required this.wikiCards,
    required this.vocabularyCount,
    this.vocabularyVersion,
    required this.practiceAvailable,
  });

  Map<String, dynamic> toJson() => {
        'generatedAt': generatedAt?.toUtc().toIso8601String(),
        'wikiCards': wikiCards.map((c) => c.toJson()).toList(),
        'vocabulary': {'count': vocabularyCount, 'version': vocabularyVersion},
        'practice': {'available': practiceAvailable},
      };

  @override
  List<Object?> get props => [generatedAt, wikiCards, vocabularyCount, vocabularyVersion, practiceAvailable];
}

class LessonVocabulary extends Equatable {
  final String word;
  final String? pos;
  final String meaning;
  final String? englishDesc;
  final String? language;

  const LessonVocabulary({
    required this.word,
    this.pos,
    required this.meaning,
    this.englishDesc,
    this.language,
  });

  Map<String, dynamic> toJson() => {
        'word': word,
        'pos': pos,
        'meaning': meaning,
        'englishDesc': englishDesc,
        'language': language,
      };

  @override
  List<Object?> get props => [word, meaning];
}

class LessonQuiz extends Equatable {
  final String type;
  final LessonAnswerMode answerMode;
  final String? targetWord;
  final String question;
  final List<String> options;
  final List<String> correctAnswers;
  final String explanation;

  const LessonQuiz({
    required this.type,
    required this.answerMode,
    this.targetWord,
    required this.question,
    required this.options,
    required this.correctAnswers,
    required this.explanation,
  });

  bool grade(Object? answer) {
    var text = '';
    if (answer is int && answerMode == LessonAnswerMode.choice && answer >= 0 && answer < options.length) {
      text = options[answer];
    } else if (answer != null) {
      text = answer.toString();
    }
    final normalized = text.trim().toLowerCase();
    return normalized.isNotEmpty && correctAnswers.any((a) => a.trim().toLowerCase() == normalized);
  }

  Map<String, dynamic> toJson() => {
        'type': type,
        'answerMode': answerMode == LessonAnswerMode.choice ? 'CHOICE' : 'TEXT',
        'targetWord': targetWord,
        'question': question,
        'options': options,
        'correctAnswers': correctAnswers,
        'explanation': explanation,
      };

  @override
  List<Object?> get props => [type, question, options, correctAnswers];
}

class OfflineLesson extends Equatable {
  final String simplifiedText;
  final List<LessonVocabulary> vocabularies;
  final List<LessonQuiz> quizzes;

  const OfflineLesson({
    required this.simplifiedText,
    required this.vocabularies,
    required this.quizzes,
  });

  Map<String, dynamic> toJson() => {
        'simplifiedText': simplifiedText,
        'vocabularies': vocabularies.map((v) => v.toJson()).toList(),
        'quizzes': quizzes.map((q) => q.toJson()).toList(),
      };

  @override
  List<Object?> get props => [simplifiedText, vocabularies, quizzes];
}

class SavedWikiCard extends Equatable {
  final WikiCardMeta meta;
  final OfflineLesson lesson;
  final DateTime savedAt;

  const SavedWikiCard({required this.meta, required this.lesson, required this.savedAt});

  Map<String, dynamic> toJson() => {
        ...meta.toJson(),
        'lesson': lesson.toJson(),
        'savedAt': savedAt.toUtc().toIso8601String(),
      };

  @override
  List<Object?> get props => [meta, lesson, savedAt];
}

class VocabularyEntry extends Equatable {
  final int id;
  final String word;
  final String meaning;
  final String? pos;
  final String? englishDesc;
  final String? language;
  final int cardId;
  final String cardTitle;

  const VocabularyEntry({
    required this.id,
    required this.word,
    required this.meaning,
    this.pos,
    this.englishDesc,
    this.language,
    required this.cardId,
    required this.cardTitle,
  });

  Map<String, dynamic> toJson() => {
        'id': id,
        'word': word,
        'meaning': meaning,
        'pos': pos,
        'englishDesc': englishDesc,
        'language': language,
        'cardId': cardId,
        'cardTitle': cardTitle,
      };

  @override
  List<Object?> get props => [id, word, meaning];
}

class SavedVocabulary extends Equatable {
  final String? version;
  final List<VocabularyEntry> items;
  final DateTime savedAt;

  const SavedVocabulary({this.version, required this.items, required this.savedAt});

  Map<String, dynamic> toJson() => {
        'version': version,
        'count': items.length,
        'items': items.map((i) => i.toJson()).toList(),
        'savedAt': savedAt.toUtc().toIso8601String(),
      };

  @override
  List<Object?> get props => [version, items.length, savedAt];
}

class PackTopic extends Equatable {
  final int topicId;
  final String name;

  const PackTopic({required this.topicId, required this.name});

  Map<String, dynamic> toJson() => {'topicId': topicId, 'name': name};

  @override
  List<Object?> get props => [topicId, name];
}

class PackQuestion extends Equatable {
  final int questionId;
  final String questionText;
  final List<String> options;
  final String topicName;
  final int difficulty;
  final int correctIndex;
  final String? explanation;

  const PackQuestion({
    required this.questionId,
    required this.questionText,
    required this.options,
    required this.topicName,
    required this.difficulty,
    required this.correctIndex,
    this.explanation,
  });

  Map<String, dynamic> toJson() => {
        'questionId': questionId,
        'questionText': questionText,
        'options': options,
        'topicName': topicName,
        'difficulty': difficulty,
        'correctIndex': correctIndex,
        'explanation': explanation,
      };

  @override
  List<Object?> get props => [questionId, correctIndex];
}

class PracticePack extends Equatable {
  final String packId;
  final String packToken;
  final DateTime issuedAt;
  final DateTime expiresAt;
  final List<PackTopic> topics;
  final List<PackQuestion> questions;

  const PracticePack({
    required this.packId,
    required this.packToken,
    required this.issuedAt,
    required this.expiresAt,
    required this.topics,
    required this.questions,
  });

  bool isExpiredAt(DateTime now) => !now.isBefore(expiresAt);

  Map<String, dynamic> toJson() => {
        'packId': packId,
        'packToken': packToken,
        'issuedAt': issuedAt.toUtc().toIso8601String(),
        'expiresAt': expiresAt.toUtc().toIso8601String(),
        'topics': topics.map((t) => t.toJson()).toList(),
        'questions': questions.map((q) => q.toJson()).toList(),
      };

  @override
  List<Object?> get props => [packId];
}

enum PackSyncStatus {
  notStarted('NOT_STARTED'),
  pending('PENDING'),
  synced('SYNCED'),
  rejected('REJECTED');

  final String code;
  const PackSyncStatus(this.code);

  static PackSyncStatus fromCode(String? code) {
    for (final status in PackSyncStatus.values) {
      if (status.code == code) return status;
    }
    return PackSyncStatus.notStarted;
  }
}

class PackAttempt extends Equatable {
  final Map<int, int> answers;
  final DateTime completedAt;
  final int correctCount;
  final int totalQuestions;

  const PackAttempt({
    required this.answers,
    required this.completedAt,
    required this.correctCount,
    required this.totalQuestions,
  });

  double get scorePercent => totalQuestions == 0 ? 0 : correctCount * 100 / totalQuestions;

  Map<String, dynamic> toJson() => {
        'answers': answers.map((k, v) => MapEntry(k.toString(), v)),
        'completedAt': completedAt.toUtc().toIso8601String(),
        'correctCount': correctCount,
        'totalQuestions': totalQuestions,
      };

  @override
  List<Object?> get props => [answers, completedAt, correctCount, totalQuestions];
}

class SyncedChange extends Equatable {
  final int topicId;
  final String name;
  final double scoreBefore;
  final double scoreAfter;
  final String statusAfter;

  const SyncedChange({
    required this.topicId,
    required this.name,
    required this.scoreBefore,
    required this.scoreAfter,
    required this.statusAfter,
  });

  double get delta => scoreAfter - scoreBefore;

  Map<String, dynamic> toJson() => {
        'topicId': topicId,
        'name': name,
        'scoreBefore': scoreBefore,
        'scoreAfter': scoreAfter,
        'statusAfter': statusAfter,
      };

  @override
  List<Object?> get props => [topicId, scoreBefore, scoreAfter, statusAfter];
}

class SavedPack extends Equatable {
  final PracticePack pack;
  final DateTime savedAt;
  final PackAttempt? attempt;
  final PackSyncStatus syncStatus;
  final String? syncMessage;
  final List<SyncedChange> changes;

  const SavedPack({
    required this.pack,
    required this.savedAt,
    this.attempt,
    this.syncStatus = PackSyncStatus.notStarted,
    this.syncMessage,
    this.changes = const [],
  });

  SavedPack copyWith({
    PackAttempt? attempt,
    PackSyncStatus? syncStatus,
    String? syncMessage,
    bool clearSyncMessage = false,
    List<SyncedChange>? changes,
  }) {
    return SavedPack(
      pack: pack,
      savedAt: savedAt,
      attempt: attempt ?? this.attempt,
      syncStatus: syncStatus ?? this.syncStatus,
      syncMessage: clearSyncMessage ? null : (syncMessage ?? this.syncMessage),
      changes: changes ?? this.changes,
    );
  }

  Map<String, dynamic> toJson() => {
        'pack': pack.toJson(),
        'savedAt': savedAt.toUtc().toIso8601String(),
        'attempt': attempt?.toJson(),
        'syncStatus': syncStatus.code,
        'syncMessage': syncMessage,
        'changes': changes.map((c) => c.toJson()).toList(),
      };

  @override
  List<Object?> get props => [pack, savedAt, attempt, syncStatus, syncMessage, changes];
}

class PendingOperation extends Equatable {
  final String opId;
  final String packId;
  final String packToken;
  final Map<int, int?> answers;
  final DateTime completedAt;
  final int attempts;
  final DateTime? nextAttemptAt;
  final String? lastError;

  const PendingOperation({
    required this.opId,
    required this.packId,
    required this.packToken,
    required this.answers,
    required this.completedAt,
    this.attempts = 0,
    this.nextAttemptAt,
    this.lastError,
  });

  PendingOperation retryLater(DateTime now, String? error) {
    final nextAttempts = attempts + 1;
    final seconds = (30 * (1 << (nextAttempts - 1).clamp(0, 6))).clamp(30, 1800);
    return PendingOperation(
      opId: opId,
      packId: packId,
      packToken: packToken,
      answers: answers,
      completedAt: completedAt,
      attempts: nextAttempts,
      nextAttemptAt: now.add(Duration(seconds: seconds)),
      lastError: error,
    );
  }

  bool isDueAt(DateTime now) => nextAttemptAt == null || !now.isBefore(nextAttemptAt!);

  Map<String, dynamic> toRequest() => {
        'opId': opId,
        'type': 'PRACTICE_RESULT',
        'packToken': packToken,
        'answers': answers.entries.map((e) => {'questionId': e.key, 'selectedIndex': e.value}).toList(),
        'completedAt': completedAt.toUtc().toIso8601String(),
      };

  Map<String, dynamic> toJson() => {
        'opId': opId,
        'packId': packId,
        'packToken': packToken,
        'answers': answers.map((k, v) => MapEntry(k.toString(), v)),
        'completedAt': completedAt.toUtc().toIso8601String(),
        'attempts': attempts,
        'nextAttemptAt': nextAttemptAt?.toUtc().toIso8601String(),
        'lastError': lastError,
      };

  @override
  List<Object?> get props => [opId, attempts, nextAttemptAt];
}

enum SyncOutcome { applied, duplicate, rejected, retry }

class SyncOperationResult extends Equatable {
  final String opId;
  final SyncOutcome outcome;
  final String? code;
  final String? message;
  final List<SyncedChange> changes;

  const SyncOperationResult({
    required this.opId,
    required this.outcome,
    this.code,
    this.message,
    this.changes = const [],
  });

  @override
  List<Object?> get props => [opId, outcome, code];
}

class SyncSummary extends Equatable {
  final int applied;
  final int rejected;
  final int remaining;
  final bool reachedServer;
  final String? errorMessage;

  const SyncSummary({
    this.applied = 0,
    this.rejected = 0,
    this.remaining = 0,
    this.reachedServer = false,
    this.errorMessage,
  });

  @override
  List<Object?> get props => [applied, rejected, remaining, reachedServer, errorMessage];
}
