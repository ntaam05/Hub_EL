import '../../domain/entities/adaptive_entities.dart';

abstract class AdaptiveJson {
  static Map<String, dynamic> map(dynamic value) {
    if (value is Map<String, dynamic>) return value;
    if (value is Map) return Map<String, dynamic>.from(value);
    throw const FormatException('Dữ liệu phân tích không đúng định dạng');
  }

  static List<dynamic> list(dynamic value) => value is List ? value : const [];

  static double toDouble(dynamic value, [double fallback = 0]) {
    if (value is num) return value.toDouble();
    if (value is String) return double.tryParse(value) ?? fallback;
    return fallback;
  }

  static double? toDoubleOrNull(dynamic value) {
    if (value is num) return value.toDouble();
    if (value is String) return double.tryParse(value);
    return null;
  }

  static int toInt(dynamic value, [int fallback = 0]) {
    if (value is int) return value;
    if (value is num) return value.toInt();
    if (value is String) return int.tryParse(value) ?? fallback;
    return fallback;
  }

  static int? toIntOrNull(dynamic value) {
    if (value is int) return value;
    if (value is num) return value.toInt();
    if (value is String) return int.tryParse(value);
    return null;
  }

  static String text(dynamic value, [String fallback = '']) {
    if (value == null) return fallback;
    final result = value.toString().trim();
    return result.isEmpty ? fallback : result;
  }

  static String? textOrNull(dynamic value) {
    if (value == null) return null;
    final result = value.toString().trim();
    return result.isEmpty ? null : result;
  }

  static DateTime? date(dynamic value) {
    if (value is! String) return null;
    return DateTime.tryParse(value)?.toLocal();
  }

  static List<String> strings(dynamic value) =>
      list(value).map((e) => text(e)).where((e) => e.isNotEmpty).toList();

  static TopicMastery topic(dynamic raw) {
    final json = map(raw);
    return TopicMastery(
      topicId: toInt(json['topicId']),
      name: text(json['name'], 'Chủ đề'),
      category: textOrNull(json['category']),
      masteryScore: toDouble(json['masteryScore']),
      status: MasteryStatus.fromCode(textOrNull(json['status'])),
      attemptsCount: toInt(json['attemptsCount']),
      correctCount: toInt(json['correctCount']),
      correctRate: toDouble(json['correctRate']),
      sessionsCount: toInt(json['sessionsCount']),
      lastPracticedAt: date(json['lastPracticedAt']),
    );
  }

  static AdaptiveOverview overview(dynamic raw) {
    final json = map(raw);
    final totals = json['totals'] is Map ? map(json['totals']) : const <String, dynamic>{};
    final counts = json['statusCounts'] is Map ? map(json['statusCounts']) : const <String, dynamic>{};
    final lastSession = json['lastSession'] is Map ? map(json['lastSession']) : null;

    return AdaptiveOverview(
      topicCount: toInt(totals['topics']),
      attempts: toInt(totals['attempts']),
      correct: toInt(totals['correct']),
      correctRate: toDouble(totals['correctRate']),
      averageMastery: toDoubleOrNull(totals['averageMastery']),
      statusCounts: {
        for (final status in MasteryStatus.values) status: toInt(counts[status.code]),
      },
      weakest: list(json['weakest']).map(topic).toList(),
      strongest: list(json['strongest']).map(topic).toList(),
      lastSessionAt: lastSession == null ? null : date(lastSession['at']),
      lastSessionChanges: lastSession == null
          ? const []
          : list(lastSession['changes']).map((raw) {
              final change = map(raw);
              return ScoreChange(
                topicId: toInt(change['topicId']),
                name: text(change['name'], 'Chủ đề'),
                scoreBefore: toDouble(change['scoreBefore']),
                scoreAfter: toDouble(change['scoreAfter']),
                status: MasteryStatus.fromCode(textOrNull(change['status'])),
              );
            }).toList(),
    );
  }

  static TopicPage topicPage(dynamic raw) {
    final json = map(raw);
    final pagination = json['pagination'] is Map ? map(json['pagination']) : const <String, dynamic>{};
    final items = list(json['items']).map(topic).toList();
    return TopicPage(
      items: items,
      page: toInt(pagination['page'], 1),
      totalPages: toInt(pagination['totalPages'], 1),
      total: toInt(pagination['total'], items.length),
    );
  }

  static TopicHistory topicHistory(dynamic raw) {
    final json = map(raw);
    final info = json['topic'] is Map ? map(json['topic']) : const <String, dynamic>{};
    final points = list(json['history']).map((raw) {
      final point = map(raw);
      return HistoryPoint(
        attempt: toInt(point['attempt']),
        scoreBefore: toDouble(point['scoreBefore']),
        scoreAfter: toDouble(point['scoreAfter']),
        status: MasteryStatus.fromCode(textOrNull(point['status'])),
        at: date(point['at']),
      );
    }).toList();

    return TopicHistory(
      topicId: toInt(info['topicId']),
      name: text(info['name'], 'Chủ đề'),
      category: textOrNull(info['category']),
      current: json['current'] is Map ? topic(json['current']) : null,
      points: points,
    );
  }

  static List<TopicRecommendation> recommendations(dynamic raw) {
    final json = map(raw);
    return list(json['topics']).map((raw) {
      final item = map(raw);
      final videos = list(item['videos'])
          .map((raw) {
            final video = map(raw);
            return RecommendedVideo(
              kind: RecommendedVideoKind.fromCode(textOrNull(video['kind'])),
              youtubeId: text(video['youtubeId']),
              title: text(video['title'], 'Video'),
              channelName: textOrNull(video['channelName']),
              thumbnailUrl: textOrNull(video['thumbnailUrl']),
              reason: text(video['reason']),
            );
          })
          .where((video) => video.youtubeId.isNotEmpty)
          .toList();
      return TopicRecommendation(
        topicId: toInt(item['topicId']),
        name: text(item['name'], 'Chủ đề'),
        masteryScore: toDouble(item['masteryScore']),
        status: MasteryStatus.fromCode(textOrNull(item['status'])),
        reason: text(item['reason']),
        videos: videos,
      );
    }).toList();
  }

  static LearningInsight? insight(dynamic raw) {
    final json = map(raw);
    if (json['status'] != 'READY' || json['insight'] is! Map) return null;
    final body = map(json['insight']);
    final summary = text(body['summary']);
    if (summary.isEmpty) return null;
    return LearningInsight(
      fromAi: json['source'] == 'AI',
      stale: json['stale'] == true,
      summary: summary,
      strengths: strings(body['strengths']),
      focus: list(body['focus'])
          .map((raw) {
            final item = map(raw);
            return InsightFocus(topic: text(item['topic']), advice: text(item['advice']));
          })
          .where((item) => item.advice.isNotEmpty)
          .toList(),
      nextSteps: strings(body['nextSteps']),
    );
  }

  static PracticeSet practiceSet(dynamic raw) {
    final json = map(raw);
    final token = text(json['practiceToken']);
    if (token.isEmpty) {
      throw const FormatException('Thiếu mã bài luyện tập');
    }
    return PracticeSet(
      practiceToken: token,
      expiresAt: date(json['expiresAt']),
      topics: list(json['topics']).map((raw) {
        final item = map(raw);
        return PracticeTopic(topicId: toInt(item['topicId']), name: text(item['name'], 'Chủ đề'));
      }).toList(),
      questions: list(json['questions'])
          .map((raw) {
            final item = map(raw);
            return PracticeQuestion(
              questionId: toInt(item['questionId']),
              questionText: text(item['questionText']),
              options: strings(item['options']),
              topicName: text(item['topicName'], 'Chủ đề'),
              difficulty: toInt(item['difficulty'], 3),
            );
          })
          .where((q) => q.questionText.isNotEmpty && q.options.length >= 2)
          .toList(),
    );
  }

  static PracticeResult practiceResult(dynamic raw) {
    final json = map(raw);
    return PracticeResult(
      correctCount: toInt(json['correctCount']),
      totalQuestions: toInt(json['totalQuestions']),
      scorePercent: toDouble(json['scorePercent']),
      alreadySubmitted: json['alreadySubmitted'] == true,
      results: list(json['results']).map((raw) {
        final item = map(raw);
        return PracticeQuestionResult(
          questionId: toInt(item['questionId']),
          questionText: text(item['questionText']),
          options: strings(item['options']),
          topicName: text(item['topicName'], 'Chủ đề'),
          selectedIndex: toIntOrNull(item['selectedIndex']),
          correctIndex: toInt(item['correctIndex'], -1),
          isCorrect: item['isCorrect'] == true,
          explanation: textOrNull(item['explanation']),
        );
      }).toList(),
      changes: list(json['changes']).map((raw) {
        final item = map(raw);
        return PracticeChange(
          topicId: toInt(item['topicId']),
          name: text(item['name'], 'Chủ đề'),
          scoreBefore: toDouble(item['scoreBefore']),
          scoreAfter: toDouble(item['scoreAfter']),
          statusBefore: MasteryStatus.fromCode(textOrNull(item['statusBefore'])),
          statusAfter: MasteryStatus.fromCode(textOrNull(item['statusAfter'])),
          answered: toInt(item['answered']),
          correct: toInt(item['correct']),
        );
      }).toList(),
    );
  }
}
