import '../../../../core/network/api_result.dart';
import '../../domain/entities/adaptive_entities.dart';
import '../../domain/repositories/adaptive_repository.dart';
import '../datasources/adaptive_remote_data_source.dart';

class AdaptiveRepositoryImpl implements IAdaptiveRepository {
  final IAdaptiveRemoteDataSource remoteDataSource;

  AdaptiveRepositoryImpl({required this.remoteDataSource});

  @override
  Future<ApiResult<AdaptiveOverview>> getOverview() => remoteDataSource.getOverview();

  @override
  Future<ApiResult<TopicPage>> getTopics({
    MasteryStatus? status,
    TopicSort sort = TopicSort.recent,
    int page = 1,
    int limit = 20,
  }) {
    return remoteDataSource.getTopics(
      status: status?.code,
      sort: sort.code,
      page: page < 1 ? 1 : page,
      limit: limit.clamp(1, 50),
    );
  }

  @override
  Future<ApiResult<TopicHistory>> getTopicHistory(int topicId) => remoteDataSource.getTopicHistory(topicId);

  @override
  Future<ApiResult<List<TopicRecommendation>>> getRecommendations() => remoteDataSource.getRecommendations();

  @override
  Future<ApiResult<LearningInsight?>> getInsight() => remoteDataSource.getInsight();

  @override
  Future<ApiResult<PracticeSet>> createPractice({List<int>? topicIds, int? size}) {
    return remoteDataSource.createPractice(topicIds: topicIds, size: size);
  }

  @override
  Future<ApiResult<PracticeResult>> submitPractice({
    required String practiceToken,
    required List<PracticeAnswer> answers,
  }) {
    return remoteDataSource.submitPractice(practiceToken: practiceToken, answers: answers);
  }
}
