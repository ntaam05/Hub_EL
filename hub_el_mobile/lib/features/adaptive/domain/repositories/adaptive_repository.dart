import '../../../../core/network/api_result.dart';
import '../entities/adaptive_entities.dart';

abstract class IAdaptiveRepository {
  Future<ApiResult<AdaptiveOverview>> getOverview();

  Future<ApiResult<TopicPage>> getTopics({
    MasteryStatus? status,
    TopicSort sort = TopicSort.recent,
    int page = 1,
    int limit = 20,
  });

  Future<ApiResult<TopicHistory>> getTopicHistory(int topicId);

  Future<ApiResult<List<TopicRecommendation>>> getRecommendations();

  Future<ApiResult<LearningInsight?>> getInsight();

  Future<ApiResult<PracticeSet>> createPractice({List<int>? topicIds, int? size});

  Future<ApiResult<PracticeResult>> submitPractice({
    required String practiceToken,
    required List<PracticeAnswer> answers,
  });
}
