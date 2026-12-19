import '../../../../core/constants/api_endpoints.dart';
import '../../../../core/network/api_result.dart';
import '../../../../core/network/dio_client.dart';
import 'models/adaptive_models.dart';

class AdaptiveRepository {
  final DioClient _dio;

  AdaptiveRepository(this._dio);

  Future<ApiResult<AdaptiveOverview>> getOverview() {
    return _dio.get<AdaptiveOverview>(
      ApiEndpoints.adaptiveOverview,
      fromJson: (json) => AdaptiveOverview.fromJson(Map<String, dynamic>.from(json as Map)),
    );
  }

  Future<ApiResult<AdaptiveTopicsPage>> getTopics({
    String? status,
    String sort = 'score_asc',
    int page = 1,
    int limit = 12,
  }) {
    final query = <String, dynamic>{
      'sort': sort,
      'page': page,
      'limit': limit,
      if (status != null && status.isNotEmpty) 'status': status,
    };
    return _dio.get<AdaptiveTopicsPage>(
      ApiEndpoints.adaptiveTopics,
      queryParameters: query,
      fromJson: (json) => AdaptiveTopicsPage.fromJson(Map<String, dynamic>.from(json as Map)),
    );
  }

  Future<ApiResult<AdaptiveTopicHistory>> getTopicHistory(int topicId) {
    return _dio.get<AdaptiveTopicHistory>(
      ApiEndpoints.adaptiveTopicHistory(topicId),
      fromJson: (json) => AdaptiveTopicHistory.fromJson(Map<String, dynamic>.from(json as Map)),
    );
  }

  Future<ApiResult<List<TopicRecommendationItem>>> getRecommendations() {
    return _dio.get<List<TopicRecommendationItem>>(
      ApiEndpoints.adaptiveRecommendations,
      fromJson: (json) {
        final map = Map<String, dynamic>.from(json as Map);
        final rawTopics = (map['topics'] as List?) ?? const [];
        return rawTopics
            .whereType<Map>()
            .map((e) => TopicRecommendationItem.fromJson(Map<String, dynamic>.from(e)))
            .toList();
      },
    );
  }

  Future<ApiResult<List<RecommendedVideoItem>>> getExternalRecommendations(
    int topicId, {
    List<String> exclude = const [],
  }) {
    final query = <String, dynamic>{
      'topicId': topicId,
      if (exclude.isNotEmpty) 'exclude': exclude.join(','),
    };
    return _dio.get<List<RecommendedVideoItem>>(
      ApiEndpoints.adaptiveExternalRecommendations,
      queryParameters: query,
      fromJson: (json) {
        final map = Map<String, dynamic>.from(json as Map);
        final rawItems = (map['items'] as List?) ?? const [];
        return rawItems
            .whereType<Map>()
            .map((e) => RecommendedVideoItem.fromJson(Map<String, dynamic>.from(e)))
            .toList();
      },
    );
  }

  Future<ApiResult<AdaptiveInsightData>> getInsight() {
    return _dio.get<AdaptiveInsightData>(
      ApiEndpoints.adaptiveInsight,
      fromJson: (json) => AdaptiveInsightData.fromJson(Map<String, dynamic>.from(json as Map)),
    );
  }

  Future<ApiResult<AdaptivePracticeSet>> createPractice({
    List<int>? topicIds,
    int size = 10,
  }) {
    return _dio.post<AdaptivePracticeSet>(
      ApiEndpoints.adaptivePractice,
      data: {
        if (topicIds != null && topicIds.isNotEmpty) 'topicIds': topicIds,
        'size': size,
      },
      fromJson: (json) => AdaptivePracticeSet.fromJson(Map<String, dynamic>.from(json as Map)),
    );
  }

  Future<ApiResult<AdaptivePracticeResult>> submitPractice({
    required String practiceToken,
    required List<Map<String, dynamic>> answers,
  }) {
    return _dio.post<AdaptivePracticeResult>(
      ApiEndpoints.adaptivePracticeSubmit,
      data: {
        'practiceToken': practiceToken,
        'answers': answers,
      },
      fromJson: (json) => AdaptivePracticeResult.fromJson(Map<String, dynamic>.from(json as Map)),
    );
  }
}
