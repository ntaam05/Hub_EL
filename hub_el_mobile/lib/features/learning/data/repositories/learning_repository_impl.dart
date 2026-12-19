import '../../../../core/network/api_result.dart';
import '../../domain/entities/video_item_entity.dart';
import '../../domain/entities/video_progress_entity.dart';
import '../../domain/entities/quiz_question_entity.dart';
import '../../domain/entities/quiz_result_entity.dart';
import '../../domain/repositories/learning_repository.dart';
import '../datasources/learning_remote_data_source.dart';

class LearningRepositoryImpl implements ILearningRepository {
  final ILearningRemoteDataSource remoteDataSource;

  LearningRepositoryImpl({required this.remoteDataSource});

  @override
  Future<ApiResult<VideoSearchResultEntity>> searchVideos(String query, {String? pageToken}) {
    return remoteDataSource.searchVideos(query, pageToken: pageToken);
  }

  @override
  Future<({List<String> history, List<String> suggestions})> getSearchSuggestions(String query) {
    return remoteDataSource.getSearchSuggestions(query);
  }

  @override
  Future<ApiResult<VideoItemEntity>> checkVideoUrl(String url) {
    return remoteDataSource.checkVideoUrl(url);
  }

  @override
  Future<ApiResult<VideoDetailEntity>> getVideoDetail(String videoId) {
    return remoteDataSource.getVideoDetail(videoId);
  }

  @override
  Future<ApiResult<List<VideoItemEntity>>> getRelatedVideos(String videoId) {
    return remoteDataSource.getRelatedVideos(videoId);
  }

  @override
  Future<ApiResult<VideoProgressEntity>> getVideoProgress(String videoId) {
    return remoteDataSource.getVideoProgress(videoId);
  }

  @override
  Future<ApiResult<VideoProgressEntity>> syncVideoProgress({
    required String videoId,
    required int seconds,
    required int lastWatchedSeconds,
    Map<String, dynamic>? videoMeta,
    bool markCompleted = false,
  }) {
    return remoteDataSource.syncVideoProgress(
      videoId: videoId,
      seconds: seconds,
      lastWatchedSeconds: lastWatchedSeconds,
      videoMeta: videoMeta,
      markCompleted: markCompleted,
    );
  }

  @override
  Future<ApiResult<bool>> markVideoCompleted(String videoId) {
    return remoteDataSource.markVideoCompleted(videoId);
  }

  @override
  Future<ApiResult<QuizGeneratedEntity>> generateQuiz({
    required String videoId,
    int count = 5,
    String? mode,
  }) {
    return remoteDataSource.generateQuiz(videoId: videoId, count: count, mode: mode);
  }

  @override
  Future<ApiResult<QuizAnswerFeedbackEntity>> answerQuizQuestion({
    required String sessionId,
    required String questionId,
    required String selectedOption,
  }) {
    return remoteDataSource.answerQuizQuestion(
      sessionId: sessionId,
      questionId: questionId,
      selectedOption: selectedOption,
    );
  }

  @override
  Future<ApiResult<QuizQuestionEntity>> generateNextQuestion({
    required String sessionId,
  }) {
    return remoteDataSource.generateNextQuestion(
      sessionId: sessionId,
    );
  }

  @override
  Future<ApiResult<QuizResultEntity>> submitQuiz({
    required String sessionId,
    String? videoTitle,
    String? channelName,
  }) {
    return remoteDataSource.submitQuiz(
      sessionId: sessionId,
      videoTitle: videoTitle,
      channelName: channelName,
    );
  }
}


