import '../../../../core/network/api_result.dart';
import '../entities/quiz_result_entity.dart';
import '../repositories/learning_repository.dart';

class SubmitQuizUseCase {
  final ILearningRepository repository;

  SubmitQuizUseCase(this.repository);

  Future<ApiResult<QuizResultEntity>> call({
    required String sessionId,
    String? videoTitle,
    String? channelName,
  }) {
    return repository.submitQuiz(
      sessionId: sessionId,
      videoTitle: videoTitle,
      channelName: channelName,
    );
  }
}
