import '../../../../core/network/api_result.dart';
import '../entities/quiz_question_entity.dart';
import '../repositories/learning_repository.dart';

class GenerateQuizUseCase {
  final ILearningRepository repository;

  GenerateQuizUseCase(this.repository);

  Future<ApiResult<QuizGeneratedEntity>> call({
    required String videoId,
    int count = 5,
    String? mode,
  }) {
    return repository.generateQuiz(videoId: videoId, count: count, mode: mode);
  }
}

class AnswerQuizQuestionUseCase {
  final ILearningRepository repository;

  AnswerQuizQuestionUseCase(this.repository);

  Future<ApiResult<QuizAnswerFeedbackEntity>> call({
    required String sessionId,
    required String questionId,
    required String selectedOption,
  }) {
    return repository.answerQuizQuestion(
      sessionId: sessionId,
      questionId: questionId,
      selectedOption: selectedOption,
    );
  }
}

class GenerateNextQuestionUseCase {
  final ILearningRepository repository;

  GenerateNextQuestionUseCase(this.repository);

  Future<ApiResult<QuizQuestionEntity>> call({
    required String sessionId,
  }) {
    return repository.generateNextQuestion(
      sessionId: sessionId,
    );
  }
}
