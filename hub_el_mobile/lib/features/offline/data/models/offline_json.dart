import '../../../adaptive/data/models/adaptive_json.dart';
import '../../domain/entities/offline_entities.dart';

abstract class OfflineJson {
  static const Set<String> choiceTypes = {
    'multiple_choice',
    'guess_meaning',
    'true_false',
    'main_idea',
    'inference',
  };

  static WikiCardMeta cardMeta(dynamic raw) {
    final json = AdaptiveJson.map(raw);
    return WikiCardMeta(
      cardId: AdaptiveJson.toInt(json['cardId']),
      title: AdaptiveJson.text(json['title'], 'Thẻ Wiki'),
      rarity: AdaptiveJson.text(json['rarity'], 'N'),
      imageUrl: AdaptiveJson.textOrNull(json['imageUrl']),
      totalStars: AdaptiveJson.toInt(json['totalStars']),
      currentStar: AdaptiveJson.toInt(json['currentStar']),
      isCompleted: json['isCompleted'] == true,
      hasLesson: json['hasLesson'] == true,
      version: AdaptiveJson.textOrNull(json['version']),
    );
  }

  static OfflineManifest manifest(dynamic raw) {
    final json = AdaptiveJson.map(raw);
    final vocabulary = json['vocabulary'] is Map ? AdaptiveJson.map(json['vocabulary']) : const <String, dynamic>{};
    final practice = json['practice'] is Map ? AdaptiveJson.map(json['practice']) : const <String, dynamic>{};
    return OfflineManifest(
      generatedAt: AdaptiveJson.date(json['generatedAt']),
      wikiCards: AdaptiveJson.list(json['wikiCards']).map(cardMeta).where((c) => c.cardId > 0).toList(),
      vocabularyCount: AdaptiveJson.toInt(vocabulary['count']),
      vocabularyVersion: AdaptiveJson.textOrNull(vocabulary['version']),
      practiceAvailable: practice['available'] == true,
    );
  }

  static LessonQuiz? quiz(dynamic raw) {
    if (raw is! Map) return null;
    final json = AdaptiveJson.map(raw);
    final type = AdaptiveJson.text(json['type']);
    final question = AdaptiveJson.text(json['question']);
    final correct = AdaptiveJson.strings(json['correctAnswers']);
    if (question.isEmpty || correct.isEmpty) return null;
    final options = AdaptiveJson.strings(json['options']);
    final declared = AdaptiveJson.textOrNull(json['answerMode']);
    var mode = declared == 'CHOICE'
        ? LessonAnswerMode.choice
        : declared == 'TEXT'
            ? LessonAnswerMode.text
            : (choiceTypes.contains(type) ? LessonAnswerMode.choice : LessonAnswerMode.text);
    if (mode == LessonAnswerMode.choice && options.length < 2) mode = LessonAnswerMode.text;
    return LessonQuiz(
      type: type,
      answerMode: mode,
      targetWord: AdaptiveJson.textOrNull(json['targetWord']),
      question: question,
      options: options,
      correctAnswers: correct,
      explanation: AdaptiveJson.text(json['explanation']),
    );
  }

  static OfflineLesson lesson(dynamic raw) {
    final json = AdaptiveJson.map(raw);
    return OfflineLesson(
      simplifiedText: AdaptiveJson.text(json['simplifiedText']),
      vocabularies: AdaptiveJson.list(json['vocabularies'])
          .whereType<Map>()
          .map((raw) {
            final v = AdaptiveJson.map(raw);
            return LessonVocabulary(
              word: AdaptiveJson.text(v['word']),
              pos: AdaptiveJson.textOrNull(v['pos']),
              meaning: AdaptiveJson.text(v['meaning']),
              englishDesc: AdaptiveJson.textOrNull(v['englishDesc']),
              language: AdaptiveJson.textOrNull(v['language']),
            );
          })
          .where((v) => v.word.isNotEmpty)
          .toList(),
      quizzes: AdaptiveJson.list(json['quizzes']).map(quiz).whereType<LessonQuiz>().toList(),
    );
  }

  static SavedWikiCard wikiPackage(dynamic raw, {DateTime? savedAt}) {
    final json = AdaptiveJson.map(raw);
    final meta = cardMeta(json);
    if (meta.cardId <= 0 || json['lesson'] is! Map) {
      throw const FormatException('Bài học thẻ Wiki không hợp lệ');
    }
    return SavedWikiCard(
      meta: meta,
      lesson: lesson(json['lesson']),
      savedAt: savedAt ?? AdaptiveJson.date(json['savedAt']) ?? DateTime.now(),
    );
  }

  static VocabularyEntry vocabularyEntry(dynamic raw) {
    final json = AdaptiveJson.map(raw);
    return VocabularyEntry(
      id: AdaptiveJson.toInt(json['id']),
      word: AdaptiveJson.text(json['word']),
      meaning: AdaptiveJson.text(json['meaning']),
      pos: AdaptiveJson.textOrNull(json['pos']),
      englishDesc: AdaptiveJson.textOrNull(json['englishDesc']),
      language: AdaptiveJson.textOrNull(json['language']),
      cardId: AdaptiveJson.toInt(json['cardId']),
      cardTitle: AdaptiveJson.text(json['cardTitle']),
    );
  }

  static SavedVocabulary vocabulary(dynamic raw, {DateTime? savedAt}) {
    final json = AdaptiveJson.map(raw);
    return SavedVocabulary(
      version: AdaptiveJson.textOrNull(json['version']),
      items: AdaptiveJson.list(json['items'])
          .whereType<Map>()
          .map(vocabularyEntry)
          .where((v) => v.word.isNotEmpty && v.meaning.isNotEmpty)
          .toList(),
      savedAt: savedAt ?? AdaptiveJson.date(json['savedAt']) ?? DateTime.now(),
    );
  }

  static PracticePack pack(dynamic raw) {
    final json = AdaptiveJson.map(raw);
    final packId = AdaptiveJson.text(json['packId']);
    final token = AdaptiveJson.text(json['packToken']);
    final issuedAt = AdaptiveJson.date(json['issuedAt']);
    final expiresAt = AdaptiveJson.date(json['expiresAt']);
    if (packId.isEmpty || token.isEmpty || issuedAt == null || expiresAt == null) {
      throw const FormatException('Gói luyện tập không hợp lệ');
    }
    return PracticePack(
      packId: packId,
      packToken: token,
      issuedAt: issuedAt,
      expiresAt: expiresAt,
      topics: AdaptiveJson.list(json['topics']).whereType<Map>().map((raw) {
        final t = AdaptiveJson.map(raw);
        return PackTopic(topicId: AdaptiveJson.toInt(t['topicId']), name: AdaptiveJson.text(t['name'], 'Chủ đề'));
      }).toList(),
      questions: AdaptiveJson.list(json['questions'])
          .whereType<Map>()
          .map((raw) {
            final q = AdaptiveJson.map(raw);
            return PackQuestion(
              questionId: AdaptiveJson.toInt(q['questionId']),
              questionText: AdaptiveJson.text(q['questionText']),
              options: AdaptiveJson.strings(q['options']),
              topicName: AdaptiveJson.text(q['topicName'], 'Chủ đề'),
              difficulty: AdaptiveJson.toInt(q['difficulty'], 3),
              correctIndex: AdaptiveJson.toInt(q['correctIndex'], -1),
              explanation: AdaptiveJson.textOrNull(q['explanation']),
            );
          })
          .where((q) => q.questionText.isNotEmpty && q.options.length >= 2 && q.correctIndex >= 0 && q.correctIndex < q.options.length)
          .toList(),
    );
  }

  static Map<int, int> _intMap(dynamic raw) {
    final result = <int, int>{};
    if (raw is Map) {
      raw.forEach((key, value) {
        final k = AdaptiveJson.toIntOrNull(key);
        final v = AdaptiveJson.toIntOrNull(value);
        if (k != null && v != null) result[k] = v;
      });
    }
    return result;
  }

  static SyncedChange change(dynamic raw) {
    final json = AdaptiveJson.map(raw);
    return SyncedChange(
      topicId: AdaptiveJson.toInt(json['topicId']),
      name: AdaptiveJson.text(json['name'], 'Chủ đề'),
      scoreBefore: AdaptiveJson.toDouble(json['scoreBefore']),
      scoreAfter: AdaptiveJson.toDouble(json['scoreAfter']),
      statusAfter: AdaptiveJson.text(json['statusAfter'], 'NEW'),
    );
  }

  static SavedPack savedPack(dynamic raw) {
    final json = AdaptiveJson.map(raw);
    final attemptRaw = json['attempt'];
    PackAttempt? attempt;
    if (attemptRaw is Map) {
      final a = AdaptiveJson.map(attemptRaw);
      final completedAt = AdaptiveJson.date(a['completedAt']);
      if (completedAt != null) {
        attempt = PackAttempt(
          answers: _intMap(a['answers']),
          completedAt: completedAt,
          correctCount: AdaptiveJson.toInt(a['correctCount']),
          totalQuestions: AdaptiveJson.toInt(a['totalQuestions']),
        );
      }
    }
    return SavedPack(
      pack: pack(json['pack']),
      savedAt: AdaptiveJson.date(json['savedAt']) ?? DateTime.now(),
      attempt: attempt,
      syncStatus: PackSyncStatus.fromCode(AdaptiveJson.textOrNull(json['syncStatus'])),
      syncMessage: AdaptiveJson.textOrNull(json['syncMessage']),
      changes: AdaptiveJson.list(json['changes']).whereType<Map>().map(change).toList(),
    );
  }

  static PendingOperation pendingOperation(dynamic raw) {
    final json = AdaptiveJson.map(raw);
    final opId = AdaptiveJson.text(json['opId']);
    final completedAt = AdaptiveJson.date(json['completedAt']);
    final token = AdaptiveJson.text(json['packToken']);
    if (opId.isEmpty || completedAt == null || token.isEmpty) {
      throw const FormatException('Thao tác chờ đồng bộ không hợp lệ');
    }
    final answers = <int, int?>{};
    final rawAnswers = json['answers'];
    if (rawAnswers is Map) {
      rawAnswers.forEach((key, value) {
        final k = AdaptiveJson.toIntOrNull(key);
        if (k != null) answers[k] = AdaptiveJson.toIntOrNull(value);
      });
    }
    return PendingOperation(
      opId: opId,
      packId: AdaptiveJson.text(json['packId']),
      packToken: token,
      answers: answers,
      completedAt: completedAt,
      attempts: AdaptiveJson.toInt(json['attempts']),
      nextAttemptAt: AdaptiveJson.date(json['nextAttemptAt']),
      lastError: AdaptiveJson.textOrNull(json['lastError']),
    );
  }

  static List<SyncOperationResult> syncResults(dynamic raw) {
    final json = AdaptiveJson.map(raw);
    return AdaptiveJson.list(json['results']).whereType<Map>().map((raw) {
      final r = AdaptiveJson.map(raw);
      final status = AdaptiveJson.text(r['status']);
      final outcome = switch (status) {
        'APPLIED' => SyncOutcome.applied,
        'DUPLICATE' => SyncOutcome.duplicate,
        'REJECTED' => SyncOutcome.rejected,
        _ => SyncOutcome.retry,
      };
      final result = r['result'] is Map ? AdaptiveJson.map(r['result']) : null;
      return SyncOperationResult(
        opId: AdaptiveJson.text(r['opId']),
        outcome: outcome,
        code: AdaptiveJson.textOrNull(r['code']),
        message: AdaptiveJson.textOrNull(r['message']),
        changes: result == null ? const [] : AdaptiveJson.list(result['changes']).whereType<Map>().map(change).toList(),
      );
    }).toList();
  }
}
