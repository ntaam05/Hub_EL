import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hub_el_mobile/core/network/api_result.dart';
import 'package:hub_el_mobile/core/network/dio_client.dart';
import 'package:hub_el_mobile/core/storage/token_storage_service.dart';
import 'package:hub_el_mobile/features/adaptive/data/datasources/adaptive_remote_data_source.dart';
import 'package:hub_el_mobile/features/adaptive/data/models/adaptive_json.dart';
import 'package:hub_el_mobile/features/adaptive/data/repositories/adaptive_repository_impl.dart';
import 'package:hub_el_mobile/features/adaptive/domain/entities/adaptive_entities.dart';
import 'package:hub_el_mobile/features/adaptive/domain/repositories/adaptive_repository.dart';
import 'package:hub_el_mobile/features/adaptive/presentation/cubit/insights_cubit.dart';
import 'package:hub_el_mobile/features/adaptive/presentation/cubit/insights_state.dart';
import 'package:hub_el_mobile/features/adaptive/presentation/cubit/practice_cubit.dart';
import 'package:hub_el_mobile/features/adaptive/presentation/cubit/topic_history_cubit.dart';
import 'package:hub_el_mobile/features/adaptive/presentation/screens/learning_insights_screen.dart';
import 'package:hub_el_mobile/features/adaptive/presentation/screens/weak_topic_practice_screen.dart';
import 'package:hub_el_mobile/features/adaptive/presentation/widgets/mastery_chart.dart';
import 'package:hub_el_mobile/features/adaptive/presentation/widgets/mastery_style.dart';

const _topicJson = {
  'topicId': 186,
  'name': 'Phép chia số nguyên và ép kiểu',
  'category': null,
  'masteryScore': 56.13,
  'status': 'WEAK',
  'attemptsCount': 5,
  'correctCount': 4,
  'correctRate': 80,
  'sessionsCount': 1,
  'lastPracticedAt': '2026-12-09T16:55:34.607Z',
};

const _overviewJson = {
  'totals': {'topics': 1, 'attempts': 5, 'correct': 4, 'correctRate': 80, 'averageMastery': 56.13},
  'statusCounts': {'NEW': 0, 'WEAK': 1, 'LEARNING': 0, 'MASTERED': 0},
  'weakest': [_topicJson],
  'strongest': [],
  'lastSession': {
    'sessionId': 'vq-1',
    'at': '2026-12-09T16:55:34.640Z',
    'changes': [
      {'topicId': 186, 'name': 'Phép chia số nguyên và ép kiểu', 'scoreBefore': 50, 'scoreAfter': 56.13, 'delta': 6.13, 'status': 'WEAK'},
    ],
  },
  'lastPracticedAt': '2026-12-09T16:55:34.607Z',
};

const _emptyOverviewJson = {
  'totals': {'topics': 0, 'attempts': 0, 'correct': 0, 'correctRate': 0, 'averageMastery': null},
  'statusCounts': {'NEW': 0, 'WEAK': 0, 'LEARNING': 0, 'MASTERED': 0},
  'weakest': [],
  'strongest': [],
  'lastSession': null,
  'lastPracticedAt': null,
};

const _insightJson = {
  'status': 'READY',
  'source': 'AI',
  'insight': {
    'summary': 'Bạn đã bắt đầu làm quen với các dạng bài tập.',
    'strengths': ['Bạn đã cố gắng hoàn thành các câu hỏi đầu tiên.'],
    'focus': [
      {'topic': 'Phép chia số nguyên và ép kiểu', 'advice': 'Ôn lại quy tắc ép kiểu.'},
      {'topic': 'Rỗng', 'advice': ''},
    ],
    'nextSteps': ['Làm thêm bài luyện tập.', ''],
  },
  'cached': true,
  'stale': false,
};

const _recommendationsJson = {
  'topics': [
    {
      'topicId': 186,
      'name': 'Phép chia số nguyên và ép kiểu',
      'masteryScore': 56.13,
      'status': 'WEAK',
      'reason': 'Điểm thành thạo 56/100, dưới ngưỡng 60.',
      'videos': [
        {
          'kind': 'REVIEW_VIDEO',
          'youtubeId': 'abc123',
          'title': 'Lập trình C++ cơ bản',
          'channelName': 'Kênh A',
          'thumbnailUrl': null,
          'reason': 'Bạn đã trả lời sai 1 câu trong video này.',
        },
        {'kind': 'NEW_VIDEO', 'youtubeId': '', 'title': 'Không có id'},
      ],
    },
  ],
};

const _practiceJson = {
  'practiceToken': 'token-1',
  'expiresAt': '2026-12-10T19:13:15.701Z',
  'topics': [
    {'topicId': 186, 'name': 'Phép chia số nguyên và ép kiểu'},
  ],
  'questions': [
    {'questionId': 1, 'questionText': 'Câu một?', 'options': ['A1', 'B1', 'C1', 'D1'], 'topicId': 186, 'topicName': 'Ép kiểu', 'difficulty': 3},
    {'questionId': 2, 'questionText': 'Câu hai?', 'options': ['A2', 'B2'], 'topicId': 186, 'topicName': 'Ép kiểu', 'difficulty': 4},
    {'questionId': 3, 'questionText': 'Thiếu lựa chọn', 'options': ['Chỉ một'], 'topicId': 186, 'topicName': 'Ép kiểu', 'difficulty': 4},
  ],
  'composition': {'fresh': 2, 'previouslyWrong': 0, 'review': 0},
};

const _practiceResultJson = {
  'sessionId': 'pr-1',
  'correctCount': 1,
  'totalQuestions': 2,
  'scorePercent': 50,
  'alreadySubmitted': false,
  'results': [
    {'questionId': 1, 'questionText': 'Câu một?', 'options': ['A1', 'B1', 'C1', 'D1'], 'topicName': 'Ép kiểu', 'selectedIndex': 0, 'correctIndex': 0, 'isCorrect': true, 'explanation': 'Vì A1.'},
    {'questionId': 2, 'questionText': 'Câu hai?', 'options': ['A2', 'B2'], 'topicName': 'Ép kiểu', 'selectedIndex': null, 'correctIndex': 1, 'isCorrect': false, 'explanation': null},
  ],
  'changes': [
    {'topicId': 186, 'name': 'Ép kiểu', 'scoreBefore': 56.13, 'scoreAfter': 61.2, 'statusBefore': 'WEAK', 'statusAfter': 'LEARNING', 'answered': 2, 'correct': 1},
  ],
};

class FakeAdaptiveRepository implements IAdaptiveRepository {
  ApiResult<AdaptiveOverview> overviewResult = ApiSuccess(AdaptiveJson.overview(_overviewJson));
  ApiResult<LearningInsight?> insightResult = ApiSuccess(AdaptiveJson.insight(_insightJson));
  ApiResult<List<TopicRecommendation>> recommendationResult =
      ApiSuccess(AdaptiveJson.recommendations(_recommendationsJson));
  ApiResult<TopicPage> topicResult = ApiSuccess(AdaptiveJson.topicPage({
    'items': [_topicJson],
    'pagination': {'page': 1, 'limit': 20, 'total': 1, 'totalPages': 1},
  }));
  ApiResult<TopicHistory> historyResult = ApiSuccess(AdaptiveJson.topicHistory({
    'topic': {'topicId': 186, 'name': 'Ép kiểu', 'category': null},
    'current': _topicJson,
    'history': [
      {'attempt': 1, 'sessionId': 's1', 'scoreBefore': 50, 'scoreAfter': 40, 'delta': -10, 'status': 'WEAK', 'at': '2026-12-08T10:00:00Z'},
      {'attempt': 2, 'sessionId': 's2', 'scoreBefore': 40, 'scoreAfter': 56.13, 'delta': 16.13, 'status': 'WEAK', 'at': '2026-12-09T10:00:00Z'},
    ],
  }));
  ApiResult<PracticeSet> practiceResult = ApiSuccess(AdaptiveJson.practiceSet(_practiceJson));
  ApiResult<PracticeResult> submitResult = ApiSuccess(AdaptiveJson.practiceResult(_practiceResultJson));

  final List<String> calls = [];
  MasteryStatus? lastStatus;
  TopicSort? lastSort;
  int? lastPage;
  List<int>? lastTopicIds;
  List<PracticeAnswer>? lastAnswers;

  @override
  Future<ApiResult<AdaptiveOverview>> getOverview() async {
    calls.add('overview');
    return overviewResult;
  }

  @override
  Future<ApiResult<TopicPage>> getTopics({
    MasteryStatus? status,
    TopicSort sort = TopicSort.recent,
    int page = 1,
    int limit = 20,
  }) async {
    calls.add('topics');
    lastStatus = status;
    lastSort = sort;
    lastPage = page;
    return topicResult;
  }

  @override
  Future<ApiResult<TopicHistory>> getTopicHistory(int topicId) async {
    calls.add('history:$topicId');
    return historyResult;
  }

  @override
  Future<ApiResult<List<TopicRecommendation>>> getRecommendations() async {
    calls.add('recommendations');
    return recommendationResult;
  }

  @override
  Future<ApiResult<LearningInsight?>> getInsight() async {
    calls.add('insight');
    return insightResult;
  }

  @override
  Future<ApiResult<PracticeSet>> createPractice({List<int>? topicIds, int? size}) async {
    calls.add('practice');
    lastTopicIds = topicIds;
    return practiceResult;
  }

  @override
  Future<ApiResult<PracticeResult>> submitPractice({
    required String practiceToken,
    required List<PracticeAnswer> answers,
  }) async {
    calls.add('submit:$practiceToken');
    lastAnswers = answers;
    return submitResult;
  }
}

class FakeTokenStorage implements ITokenStorageService {
  @override
  Future<void> saveTokens({required String accessToken, String? refreshToken, String? userId}) async {}

  @override
  Future<String?> getAccessToken() async => 'access-token';

  @override
  Future<String?> getRefreshToken() async => null;

  @override
  Future<String?> getUserId() async => 'u1';

  @override
  Future<bool> hasAccessToken() async => true;

  @override
  Future<void> clearTokens() async {}
}

class CannedResponse {
  final int status;
  final Object? body;
  final bool networkError;

  const CannedResponse(this.status, this.body, {this.networkError = false});
}

class CannedAdapter implements HttpClientAdapter {
  final Map<String, CannedResponse> routes;
  final List<RequestOptions> requests = [];

  CannedAdapter(this.routes);

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    requests.add(options);
    final route = routes[options.path];
    if (route == null) {
      return ResponseBody.fromString(jsonEncode({'success': false}), 500,
          headers: {Headers.contentTypeHeader: [Headers.jsonContentType]});
    }
    if (route.networkError) {
      throw DioException.connectionError(requestOptions: options, reason: 'offline');
    }
    return ResponseBody.fromString(
      route.body is String ? route.body as String : jsonEncode(route.body),
      route.status,
      headers: {Headers.contentTypeHeader: [Headers.jsonContentType]},
    );
  }

  @override
  void close({bool force = false}) {}
}

AdaptiveRemoteDataSource _dataSource(CannedAdapter adapter) {
  final dio = Dio(BaseOptions(baseUrl: 'http://test.local', responseType: ResponseType.json));
  dio.httpClientAdapter = adapter;
  return AdaptiveRemoteDataSource(dioClient: DioClient(dio: dio, tokenStorage: FakeTokenStorage()));
}

Map<String, Object?> _ok(Object? data) => {'success': true, 'data': data};

Map<String, Object?> _err(String code, String message) => {
      'success': false,
      'error': {'code': code, 'message': message},
    };

Widget _host(Widget child, IAdaptiveRepository repository) {
  return RepositoryProvider<IAdaptiveRepository>.value(
    value: repository,
    child: MaterialApp(theme: ThemeData.dark(), home: child),
  );
}

void main() {
  group('P8 · Đọc JSON từ API Adaptive', () {
    test('1. Overview đọc đủ tổng số, trạng thái, chủ đề yếu và lần học gần nhất', () {
      final o = AdaptiveJson.overview(_overviewJson);
      expect(o.topicCount, 1);
      expect(o.attempts, 5);
      expect(o.correctRate, 80);
      expect(o.averageMastery, closeTo(56.13, 0.001));
      expect(o.countOf(MasteryStatus.weak), 1);
      expect(o.countOf(MasteryStatus.mastered), 0);
      expect(o.weakest.single.name, 'Phép chia số nguyên và ép kiểu');
      expect(o.weakest.single.status, MasteryStatus.weak);
      expect(o.weakest.single.category, isNull);
      expect(o.lastSessionChanges.single.delta, closeTo(6.13, 0.001));
      expect(o.isEmpty, isFalse);
      expect(o.canPractice, isTrue);
    });

    test('2. Overview rỗng: averageMastery null, không có lần học, không luyện được', () {
      final o = AdaptiveJson.overview(_emptyOverviewJson);
      expect(o.isEmpty, isTrue);
      expect(o.averageMastery, isNull);
      expect(o.lastSessionAt, isNull);
      expect(o.lastSessionChanges, isEmpty);
      expect(o.canPractice, isFalse);
    });

    test('3. Trạng thái lạ hoặc thiếu được coi là NEW, số dạng chuỗi vẫn đọc được', () {
      final t = AdaptiveJson.topic({'topicId': '7', 'name': '', 'masteryScore': '42.5', 'status': 'ABC'});
      expect(t.topicId, 7);
      expect(t.name, 'Chủ đề');
      expect(t.masteryScore, 42.5);
      expect(t.status, MasteryStatus.fresh);
      expect(t.lastPracticedAt, isNull);
    });

    test('4. Insight READY bỏ mục rỗng; INSUFFICIENT_DATA trả null', () {
      final i = AdaptiveJson.insight(_insightJson)!;
      expect(i.fromAi, isTrue);
      expect(i.focus.length, 1);
      expect(i.nextSteps, ['Làm thêm bài luyện tập.']);
      expect(AdaptiveJson.insight({'status': 'INSUFFICIENT_DATA'}), isNull);
      expect(AdaptiveJson.insight({'status': 'READY', 'source': 'RULES', 'insight': {'summary': ''}}), isNull);
      expect(AdaptiveJson.insight({'status': 'READY', 'source': 'RULES', 'insight': {'summary': 'OK'}})!.fromAi, isFalse);
    });

    test('5. Gợi ý bỏ video không có youtubeId', () {
      final r = AdaptiveJson.recommendations(_recommendationsJson);
      expect(r.single.videos.length, 1);
      expect(r.single.videos.single.kind, RecommendedVideoKind.review);
      expect(r.single.videos.single.thumbnailUrl, isNull);
    });

    test('6. Bài luyện tập bỏ câu có ít hơn 2 lựa chọn; thiếu token thì báo lỗi', () {
      final p = AdaptiveJson.practiceSet(_practiceJson);
      expect(p.questions.map((q) => q.questionId), [1, 2]);
      expect(p.topics.single.topicId, 186);
      expect(() => AdaptiveJson.practiceSet({'questions': []}), throwsFormatException);
    });

    test('7. Kết quả nộp bài đọc đúng câu chưa trả lời và thay đổi trạng thái', () {
      final r = AdaptiveJson.practiceResult(_practiceResultJson);
      expect(r.correctCount, 1);
      expect(r.results[1].selectedIndex, isNull);
      expect(r.results[1].explanation, isNull);
      expect(r.changes.single.statusBefore, MasteryStatus.weak);
      expect(r.changes.single.statusAfter, MasteryStatus.learning);
      expect(r.changes.single.delta, closeTo(5.07, 0.001));
    });

    test('8. Định dạng điểm và chênh lệch giống web', () {
      expect(formatScore(56.13), '56.1');
      expect(formatScore(80), '80');
      expect(formatScore(null), '—');
      expect(formatDelta(6.13), '+6.1');
      expect(formatDelta(-28.9), '−28.9');
      expect(formatDelta(0.02), '0');
    });
  });

  group('P8 · Gọi API qua DioClient', () {
    test('9. Thành công: bóc lớp {success, data} và gửi đúng tham số lọc', () async {
      final adapter = CannedAdapter({
        AdaptiveEndpoints.topics: CannedResponse(200, _ok({
          'items': [_topicJson],
          'pagination': {'page': 2, 'limit': 20, 'total': 21, 'totalPages': 2},
        })),
      });
      final repo = AdaptiveRepositoryImpl(remoteDataSource: _dataSource(adapter));
      final result = await repo.getTopics(status: MasteryStatus.weak, sort: TopicSort.scoreAsc, page: 2, limit: 99);
      expect(result, isA<ApiSuccess<TopicPage>>());
      expect(result.dataOrNull!.items.single.topicId, 186);
      expect(result.dataOrNull!.hasMore, isFalse);
      final query = adapter.requests.single.queryParameters;
      expect(query['status'], 'WEAK');
      expect(query['sort'], 'score_asc');
      expect(query['page'], 2);
      expect(query['limit'], 50);
      expect(adapter.requests.single.headers['Authorization'], 'Bearer access-token');
    });

    test('10. Cờ tắt (404 FEATURE_DISABLED) giữ nguyên mã lỗi và thông báo tiếng Việt', () async {
      final adapter = CannedAdapter({
        AdaptiveEndpoints.overview: CannedResponse(404, _err('FEATURE_DISABLED', 'Tính năng phân tích học tập chưa được bật.')),
      });
      final result = await _dataSource(adapter).getOverview();
      final failure = result as ApiFailure<AdaptiveOverview>;
      expect(failure.code, AdaptiveErrorCodes.featureDisabled);
      expect(failure.statusCode, 404);
      expect(failure.message, 'Tính năng phân tích học tập chưa được bật.');
    });

    test('11. 422 NO_TOPICS và 410 TOKEN_EXPIRED trả đúng mã', () async {
      final adapter = CannedAdapter({
        AdaptiveEndpoints.practice: CannedResponse(422, _err('NO_TOPICS', 'Không có chủ đề cần luyện.')),
        AdaptiveEndpoints.practiceSubmit: CannedResponse(410, _err('TOKEN_EXPIRED', 'Hết hạn.')),
      });
      final ds = _dataSource(adapter);
      expect((await ds.createPractice() as ApiFailure).code, 'NO_TOPICS');
      final submit = await ds.submitPractice(
        practiceToken: 't',
        answers: const [PracticeAnswer(questionId: 1, selectedIndex: null)],
      );
      expect((submit as ApiFailure).code, 'TOKEN_EXPIRED');
      final body = adapter.requests.last.data as Map;
      expect(body['answers'], [
        {'questionId': 1, 'selectedIndex': null},
      ]);
    });

    test('12. Lỗi 500 vẫn đọc được mã lỗi từ server', () async {
      final adapter = CannedAdapter({
        AdaptiveEndpoints.insight: CannedResponse(500, _err('INTERNAL_ERROR', 'Lỗi máy chủ.')),
      });
      final failure = await _dataSource(adapter).getInsight() as ApiFailure;
      expect(failure.code, 'INTERNAL_ERROR');
      expect(failure.statusCode, 500);
    });

    test('13. Mất mạng trả lỗi kết nối, không ném exception', () async {
      final adapter = CannedAdapter({
        AdaptiveEndpoints.overview: const CannedResponse(0, null, networkError: true),
      });
      final failure = await _dataSource(adapter).getOverview() as ApiFailure;
      expect(failure.code, isNotNull);
      expect(failure.message, isNotEmpty);
    });

    test('14. Dữ liệu sai định dạng trả PARSE_ERROR', () async {
      final adapter = CannedAdapter({
        AdaptiveEndpoints.overview: CannedResponse(200, _ok('không phải object')),
      });
      final failure = await _dataSource(adapter).getOverview() as ApiFailure;
      expect(failure.code, AdaptiveErrorCodes.parse);
    });
  });

  group('P8 · InsightsCubit', () {
    test('15. Tải đủ overview, nhận xét, gợi ý, danh sách chủ đề', () async {
      final repo = FakeAdaptiveRepository();
      final cubit = InsightsCubit(repository: repo);
      await cubit.load();
      expect(cubit.state.status, InsightsStatus.success);
      expect(cubit.state.insight, isNotNull);
      expect(cubit.state.recommendations.length, 1);
      expect(cubit.state.topics.length, 1);
      expect(repo.calls.toSet(), {'overview', 'insight', 'recommendations', 'topics'});
      await cubit.close();
    });

    test('16. Cờ tắt chuyển sang trạng thái disabled', () async {
      final repo = FakeAdaptiveRepository()
        ..overviewResult = const ApiFailure(message: 'Tắt', code: 'FEATURE_DISABLED', statusCode: 404);
      final cubit = InsightsCubit(repository: repo);
      await cubit.load();
      expect(cubit.state.status, InsightsStatus.disabled);
      await cubit.close();
    });

    test('17. Người dùng chưa có dữ liệu: không gọi thêm API nào khác', () async {
      final repo = FakeAdaptiveRepository()..overviewResult = ApiSuccess(AdaptiveJson.overview(_emptyOverviewJson));
      final cubit = InsightsCubit(repository: repo);
      await cubit.load();
      expect(cubit.state.status, InsightsStatus.success);
      expect(cubit.state.overview!.isEmpty, isTrue);
      expect(repo.calls, ['overview']);
      await cubit.close();
    });

    test('18. Lỗi phụ (nhận xét, gợi ý) không làm hỏng cả màn hình', () async {
      final repo = FakeAdaptiveRepository()
        ..insightResult = const ApiFailure(message: 'x')
        ..recommendationResult = const ApiFailure(message: 'y')
        ..topicResult = const ApiFailure(message: 'Không tải được chủ đề');
      final cubit = InsightsCubit(repository: repo);
      await cubit.load();
      expect(cubit.state.status, InsightsStatus.success);
      expect(cubit.state.insight, isNull);
      expect(cubit.state.recommendations, isEmpty);
      expect(cubit.state.topicsError, 'Không tải được chủ đề');
      await cubit.close();
    });

    test('19. Lỗi lần đầu hiện màn lỗi; lỗi khi kéo làm mới vẫn giữ dữ liệu cũ', () async {
      final repo = FakeAdaptiveRepository()..overviewResult = const ApiFailure(message: 'Mất mạng');
      final cubit = InsightsCubit(repository: repo);
      await cubit.load();
      expect(cubit.state.status, InsightsStatus.failure);

      repo.overviewResult = ApiSuccess(AdaptiveJson.overview(_overviewJson));
      await cubit.load();
      expect(cubit.state.status, InsightsStatus.success);

      repo.overviewResult = const ApiFailure(message: 'Mất mạng lần 2');
      await cubit.refresh();
      expect(cubit.state.status, InsightsStatus.success);
      expect(cubit.state.overview, isNotNull);
      expect(cubit.state.errorMessage, 'Mất mạng lần 2');
      await cubit.close();
    });

    test('20. Đổi bộ lọc và cách sắp xếp gọi lại API từ trang 1', () async {
      final repo = FakeAdaptiveRepository();
      final cubit = InsightsCubit(repository: repo);
      await cubit.load();
      await cubit.changeFilter(MasteryStatus.weak);
      expect(repo.lastStatus, MasteryStatus.weak);
      expect(repo.lastPage, 1);
      await cubit.changeSort(TopicSort.scoreDesc);
      expect(repo.lastSort, TopicSort.scoreDesc);
      expect(repo.lastStatus, MasteryStatus.weak);
      await cubit.changeFilter(null);
      expect(cubit.state.topicFilter, isNull);
      expect(repo.lastStatus, isNull);
      await cubit.close();
    });

    test('21. Tải thêm trang nối tiếp danh sách, hết trang thì dừng', () async {
      final repo = FakeAdaptiveRepository()
        ..topicResult = ApiSuccess(AdaptiveJson.topicPage({
          'items': [_topicJson],
          'pagination': {'page': 1, 'limit': 20, 'total': 2, 'totalPages': 2},
        }));
      final cubit = InsightsCubit(repository: repo);
      await cubit.load();
      expect(cubit.state.hasMoreTopics, isTrue);
      repo.topicResult = ApiSuccess(AdaptiveJson.topicPage({
        'items': [
          {..._topicJson, 'topicId': 200},
        ],
        'pagination': {'page': 2, 'limit': 20, 'total': 2, 'totalPages': 2},
      }));
      await cubit.loadMoreTopics();
      expect(repo.lastPage, 2);
      expect(cubit.state.topics.map((t) => t.topicId), [186, 200]);
      expect(cubit.state.hasMoreTopics, isFalse);
      final before = repo.calls.length;
      await cubit.loadMoreTopics();
      expect(repo.calls.length, before);
      await cubit.close();
    });
  });

  group('P8 · PracticeCubit và TopicHistoryCubit', () {
    test('22. Bắt đầu, chọn đáp án, nộp bài: gửi đủ mọi câu kể cả câu bỏ trống', () async {
      final repo = FakeAdaptiveRepository();
      final cubit = PracticeCubit(repository: repo, topicIds: const [186]);
      await cubit.start();
      expect(repo.lastTopicIds, [186]);
      expect(cubit.state.status, PracticeStatus.answering);
      expect(cubit.state.totalQuestions, 2);

      cubit.selectAnswer(1, 2);
      cubit.selectAnswer(1, 0);
      cubit.selectAnswer(2, 9);
      cubit.selectAnswer(99, 0);
      expect(cubit.state.answers, {1: 0});
      expect(cubit.state.isComplete, isFalse);

      await cubit.submit();
      expect(cubit.state.status, PracticeStatus.finished);
      expect(repo.calls.last, 'submit:token-1');
      expect(repo.lastAnswers!.map((a) => a.toJson()), [
        {'questionId': 1, 'selectedIndex': 0},
        {'questionId': 2, 'selectedIndex': null},
      ]);
      cubit.selectAnswer(2, 1);
      expect(cubit.state.answers, {1: 0});
      await cubit.close();
    });

    test('23. Không có chủ đề hoặc câu hỏi: trạng thái empty, không phải lỗi', () async {
      final repo = FakeAdaptiveRepository()
        ..practiceResult = const ApiFailure(message: 'Không có', code: 'NO_TOPICS', statusCode: 422);
      final cubit = PracticeCubit(repository: repo);
      await cubit.start();
      expect(cubit.state.status, PracticeStatus.empty);
      expect(cubit.state.errorCode, 'NO_TOPICS');
      await cubit.close();
    });

    test('24. Nộp khi chưa chọn câu nào thì không gọi API', () async {
      final repo = FakeAdaptiveRepository();
      final cubit = PracticeCubit(repository: repo);
      await cubit.start();
      await cubit.submit();
      expect(repo.calls.where((c) => c.startsWith('submit')), isEmpty);
      await cubit.close();
    });

    test('25. Lỗi mạng khi nộp: giữ bài làm để nộp lại; token hết hạn: báo làm bài mới', () async {
      final repo = FakeAdaptiveRepository()..submitResult = const ApiFailure(message: 'Mất mạng', code: 'NETWORK_ERROR');
      final cubit = PracticeCubit(repository: repo);
      await cubit.start();
      cubit.selectAnswer(1, 1);
      await cubit.submit();
      expect(cubit.state.status, PracticeStatus.answering);
      expect(cubit.state.answers, {1: 1});
      expect(cubit.state.submitError, 'Mất mạng');

      repo.submitResult = const ApiFailure(message: 'x', code: 'IN_PROGRESS', statusCode: 409);
      await cubit.submit();
      expect(cubit.state.submitError, contains('đang được chấm'));

      repo.submitResult = const ApiFailure(message: 'x', code: 'TOKEN_EXPIRED', statusCode: 410);
      await cubit.submit();
      expect(cubit.state.status, PracticeStatus.failure);
      expect(cubit.state.errorMessage, contains('hết hạn'));
      await cubit.close();
    });

    test('26. Lịch sử chủ đề tải đúng và báo lỗi khi thất bại', () async {
      final repo = FakeAdaptiveRepository();
      final cubit = TopicHistoryCubit(repository: repo, topicId: 186);
      await cubit.load();
      expect(cubit.state.status, TopicHistoryStatus.success);
      expect(cubit.state.history!.points.length, 2);
      repo.historyResult = const ApiFailure(message: 'Không tìm thấy', code: 'TOPIC_NOT_FOUND', statusCode: 404);
      await cubit.load();
      expect(cubit.state.status, TopicHistoryStatus.failure);
      expect(cubit.state.errorMessage, 'Không tìm thấy');
      await cubit.close();
    });

    test('27. Biểu đồ: điểm đầu là scoreBefore của lần 1, tọa độ nằm trong khung', () {
      final history = (FakeAdaptiveRepository().historyResult as ApiSuccess<TopicHistory>).data;
      final painter = MasteryChartPainter(
        points: history.points,
        lineColor: Colors.blue,
        gridColor: Colors.grey,
        labelColor: Colors.grey,
        surfaceColor: Colors.black,
      );
      expect(painter.values, [50, 40, 56.13]);
      const size = Size(300, 200);
      final top = MasteryChartPainter.pointAt(0, 3, 100, size);
      final bottom = MasteryChartPainter.pointAt(2, 3, 0, size);
      expect(top.dy, MasteryChartPainter.topPad);
      expect(bottom.dy, size.height - MasteryChartPainter.bottomPad);
      expect(bottom.dx, size.width - MasteryChartPainter.rightPad);
      expect(MasteryChartPainter.pointAt(0, 1, 150, size).dy, MasteryChartPainter.topPad);
    });
  });

  group('P8 · Giao diện', () {
    testWidgets('28. Màn Phân tích hiển thị tổng quan, nhận xét AI, gợi ý và chủ đề yếu', (tester) async {
      tester.view.physicalSize = const Size(936, 4000);
      tester.view.devicePixelRatio = 2.6;
      addTearDown(tester.view.reset);

      await tester.pumpWidget(_host(const LearningInsightsScreen(), FakeAdaptiveRepository()));
      await tester.pumpAndSettle();

      expect(find.text('PHÂN TÍCH HỌC TẬP'), findsOneWidget);
      expect(find.text('Chủ đề đã học'), findsOneWidget);
      expect(find.text('Luyện chủ đề yếu'), findsOneWidget);
      expect(find.text('Nhận xét của trợ lý học tập'), findsOneWidget);
      expect(find.text('Gợi ý cho bạn'), findsOneWidget);
      expect(find.text('Cần cải thiện'), findsWidgets);
      expect(find.text('Phép chia số nguyên và ép kiểu'), findsWidgets);
      expect(tester.takeException(), isNull);
    });

    testWidgets('29. Màn Phân tích khi cờ tắt và khi chưa có dữ liệu', (tester) async {
      final disabled = FakeAdaptiveRepository()
        ..overviewResult = const ApiFailure(message: 'Tắt', code: 'FEATURE_DISABLED', statusCode: 404);
      await tester.pumpWidget(_host(const LearningInsightsScreen(), disabled));
      await tester.pumpAndSettle();
      expect(find.text('Tính năng chưa được bật'), findsOneWidget);

      final empty = FakeAdaptiveRepository()..overviewResult = ApiSuccess(AdaptiveJson.overview(_emptyOverviewJson));
      await tester.pumpWidget(_host(const LearningInsightsScreen(key: ValueKey('empty')), empty));
      await tester.pumpAndSettle();
      expect(find.text('Chưa có dữ liệu phân tích'), findsOneWidget);
    });

    testWidgets('30. Luyện tập: chọn đáp án, nộp bài, xem kết quả và đáp án đúng', (tester) async {
      tester.view.physicalSize = const Size(936, 6000);
      tester.view.devicePixelRatio = 2.6;
      addTearDown(tester.view.reset);

      final repo = FakeAdaptiveRepository();
      await tester.pumpWidget(_host(const WeakTopicPracticeScreen(topicIds: [186]), repo));
      await tester.pumpAndSettle();

      expect(find.text('Câu một?'), findsOneWidget);
      expect(find.text('Đã chọn 0/2'), findsOneWidget);
      await tester.tap(find.text('A1'));
      await tester.tap(find.text('B2'));
      await tester.pump();
      expect(find.text('Đã chọn 2/2'), findsOneWidget);

      await tester.tap(find.text('Nộp bài'));
      await tester.pumpAndSettle();
      expect(find.text('KẾT QUẢ'), findsOneWidget);
      expect(find.text('1/2'), findsOneWidget);
      expect(find.text('Mức thành thạo thay đổi'), findsOneWidget);
      expect(find.text('Chưa trả lời'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  });
}
