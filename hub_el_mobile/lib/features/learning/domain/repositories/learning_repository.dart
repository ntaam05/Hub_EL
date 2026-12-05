import '../../../../core/network/api_result.dart';
import '../entities/video_item_entity.dart';
import '../entities/video_progress_entity.dart';
import '../entities/quiz_question_entity.dart';
import '../entities/quiz_result_entity.dart';

abstract class ILearningRepository {
  Future<ApiResult<VideoSearchResultEntity>> searchVideos(String query, {String? pageToken});
  Future<({List<String> history, List<String> suggestions})> getSearchSuggestions(String query);
  Future<ApiResult<VideoItemEntity>> checkVideoUrl(String url);
  Future<ApiResult<VideoDetailEntity>> getVideoDetail(String videoId);
  Future<ApiResult<List<VideoItemEntity>>> getRelatedVideos(String videoId);
  Future<ApiResult<VideoProgressEntity>> getVideoProgress(String videoId);
  Future<ApiResult<VideoProgressEntity>> syncVideoProgress({
    required String videoId,
    required int seconds,
    required int lastWatchedSeconds,
    Map<String, dynamic>? videoMeta,
    bool markCompleted = false,
  });
  Future<ApiResult<bool>> markVideoCompleted(String videoId);
  Future<ApiResult<QuizGeneratedEntity>> generateQuiz({
    required String videoId,
    int count = 5,
    String? mode,
  });
  Future<ApiResult<QuizAnswerFeedbackEntity>> answerQuizQuestion({
    required String sessionId,
    required String questionId,
    required String selectedOption,
  });
  Future<ApiResult<QuizQuestionEntity>> generateNextQuestion({
    required String sessionId,
  });
  Future<ApiResult<QuizResultEntity>> submitQuiz({
    required String sessionId,
    String? videoTitle,
    String? channelName,
  });
}


