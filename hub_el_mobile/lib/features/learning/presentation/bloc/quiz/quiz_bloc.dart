import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:hub_el_mobile/core/network/api_result.dart';
import 'package:hub_el_mobile/features/learning/domain/entities/quiz_question_entity.dart';
import 'package:hub_el_mobile/features/learning/domain/entities/quiz_result_entity.dart';
import 'package:hub_el_mobile/features/learning/domain/usecases/generate_quiz_usecase.dart';
import 'package:hub_el_mobile/features/learning/domain/usecases/submit_quiz_usecase.dart';
import 'quiz_event.dart';
import 'quiz_state.dart';

class QuizBloc extends Bloc<QuizEvent, QuizState> {
  final GenerateQuizUseCase generateQuizUseCase;
  final AnswerQuizQuestionUseCase? answerQuizQuestionUseCase;
  final GenerateNextQuestionUseCase? generateNextQuestionUseCase;
  final SubmitQuizUseCase submitQuizUseCase;

  QuizBloc({
    required this.generateQuizUseCase,
    this.answerQuizQuestionUseCase,
    this.generateNextQuestionUseCase,
    required this.submitQuizUseCase,
  }) : super(const QuizInitial()) {
    on<GenerateQuizRequested>(_onGenerateQuizRequested);
    on<QuizAnswerSelected>(_onAnswerSelected);
    on<QuizNextQuestionRequested>(_onNextQuestionRequested);
    on<QuizSubmitRequested>(_onSubmitRequested);
    on<QuizDismissRewardModal>(_onDismissRewardModal);
    on<QuizRetryRequested>(_onRetryRequested);
    on<QuizResetRequested>(_onResetRequested);
  }

  Future<void> _onGenerateQuizRequested(
    GenerateQuizRequested event,
    Emitter<QuizState> emit,
  ) async {
    emit(QuizGenerating(count: event.count));

    final result = await generateQuizUseCase(
      videoId: event.videoId,
      count: event.count,
      mode: 'adaptive',
    );

    if (result is ApiSuccess<QuizGeneratedEntity>) {
      final initialDifficulty = result.data.difficultyLevel;
      emit(QuizLoaded(
        sessionId: result.data.sessionId,
        videoId: event.videoId,
        questions: result.data.questions,
        totalCount: event.count,
        currentIndex: 0,
        difficultyLevel: initialDifficulty,
        questionDifficulties: {0: initialDifficulty},
        userAnswers: const {},
      ));
    } else if (result is ApiFailure<QuizGeneratedEntity>) {
      emit(QuizError(message: result.message));
    }
  }

  Future<void> _onAnswerSelected(
    QuizAnswerSelected event,
    Emitter<QuizState> emit,
  ) async {
    if (state is! QuizLoaded) return;
    final current = state as QuizLoaded;
    if (current.isSubmitted || current.isCheckingAnswer) return;
    if (current.userAnswers.containsKey(event.questionIndex)) return;
    if (event.questionIndex < 0 || event.questionIndex >= current.questions.length) {
      return;
    }

    // Khi làm lại bài (ôn tập cục bộ sau khi đã nộp), đáp án chuẩn đã được xác minh sẵn
    if (current.isPracticeRetry) {
      final updatedAnswers = Map<int, String>.from(current.userAnswers);
      updatedAnswers[event.questionIndex] = event.option;
      emit(current.copyWith(
        userAnswers: updatedAnswers,
        clearNextQuestionError: true,
      ));
      return;
    }

    final targetQuestion = current.questions[event.questionIndex];
    if (current.sessionId.isEmpty || targetQuestion.id.isEmpty) {
      emit(current.copyWith(
        nextQuestionError: 'Phiên làm bài không hợp lệ!',
      ));
      return;
    }

    emit(current.copyWith(
      isCheckingAnswer: true,
      clearNextQuestionError: true,
    ));

    final result = answerQuizQuestionUseCase != null
        ? await answerQuizQuestionUseCase!(
            sessionId: current.sessionId,
            questionId: targetQuestion.id,
            selectedOption: event.option,
          )
        : await generateQuizUseCase.repository.answerQuizQuestion(
            sessionId: current.sessionId,
            questionId: targetQuestion.id,
            selectedOption: event.option,
          );

    if (state is! QuizLoaded) return;
    final latest = state as QuizLoaded;

    if (result is ApiSuccess<QuizAnswerFeedbackEntity>) {
      final feedback = result.data;
      final updatedQuestions = List<QuizQuestionEntity>.from(latest.questions);
      updatedQuestions[event.questionIndex] =
          updatedQuestions[event.questionIndex].copyWith(
        correctAnswer: feedback.correctAnswer,
        explanation: feedback.explanation,
      );

      final updatedAnswers = Map<int, String>.from(latest.userAnswers);
      updatedAnswers[event.questionIndex] = event.option;

      emit(latest.copyWith(
        questions: updatedQuestions,
        userAnswers: updatedAnswers,
        isCheckingAnswer: false,
        clearNextQuestionError: true,
      ));
    } else if (result is ApiFailure<QuizAnswerFeedbackEntity>) {
      emit(latest.copyWith(
        isCheckingAnswer: false,
        nextQuestionError: result.message,
      ));
    }
  }

  Future<void> _onNextQuestionRequested(
    QuizNextQuestionRequested event,
    Emitter<QuizState> emit,
  ) async {
    if (state is! QuizLoaded) return;
    final current = state as QuizLoaded;
    if (current.isLoadingNext || current.isCheckingAnswer || current.isSubmitted) {
      return;
    }

    final idx = current.currentIndex;
    final selected = current.userAnswers[idx];
    if (selected == null) return;

    // Nếu câu tiếp theo đã có sẵn (ví dụ khi làm lại bài), chuyển tiếp luôn
    if (idx + 1 < current.questions.length) {
      emit(current.copyWith(
        currentIndex: idx + 1,
        clearNextQuestionError: true,
      ));
      return;
    }

    if (current.sessionId.isEmpty) {
      emit(current.copyWith(
        nextQuestionError: 'Phiên làm bài không hợp lệ!',
      ));
      return;
    }

    final currentQuestion = current.questions[idx];
    final isCorrect = currentQuestion.correctAnswer.isNotEmpty &&
        selected.trim().toUpperCase() ==
            currentQuestion.correctAnswer.trim().toUpperCase();
    final currentDiff =
        current.questionDifficulties[idx] ?? current.difficultyLevel;
    final fallbackNextLevel =
        isCorrect ? (currentDiff + 1).clamp(1, 5) : (currentDiff - 1).clamp(1, 5);

    emit(current.copyWith(isLoadingNext: true, clearNextQuestionError: true));

    final result = generateNextQuestionUseCase != null
        ? await generateNextQuestionUseCase!(sessionId: current.sessionId)
        : await generateQuizUseCase.repository.generateNextQuestion(
            sessionId: current.sessionId,
          );

    if (state is! QuizLoaded) return;
    final latest = state as QuizLoaded;

    if (result is ApiSuccess<QuizQuestionEntity>) {
      final nextLevel = result.data.difficultyLevel ?? fallbackNextLevel;
      final updatedQuestions = List<QuizQuestionEntity>.from(latest.questions)
        ..add(result.data);
      final nextIdx = updatedQuestions.length - 1;
      final updatedDiffs = Map<int, int>.from(latest.questionDifficulties);
      updatedDiffs[nextIdx] = nextLevel;

      emit(latest.copyWith(
        questions: updatedQuestions,
        currentIndex: nextIdx,
        difficultyLevel: nextLevel,
        questionDifficulties: updatedDiffs,
        isLoadingNext: false,
        clearNextQuestionError: true,
      ));
    } else if (result is ApiFailure<QuizQuestionEntity>) {
      emit(latest.copyWith(
        isLoadingNext: false,
        nextQuestionError: result.message,
      ));
    }
  }

  Future<void> _onSubmitRequested(
    QuizSubmitRequested event,
    Emitter<QuizState> emit,
  ) async {
    if (state is! QuizLoaded) return;
    final current = state as QuizLoaded;
    if (current.isSubmitted || current.isSubmitting || current.isCheckingAnswer) {
      return;
    }

    // Ôn tập lại cục bộ sau khi đã nộp bài trước đó: không gọi lại /submit
    if (current.isPracticeRetry) {
      final correctCount = current.calculatedCorrectCount;
      final practiceResult = QuizResultEntity(
        score: correctCount,
        correctCount: correctCount,
        totalQuizzes: current.questions.length,
        earnedXP: 0,
        earnedCoins: 0,
      );
      emit(current.copyWith(
        isSubmitting: false,
        isSubmitted: true,
        result: practiceResult,
        showRewardModal: false,
        clearNextQuestionError: true,
      ));
      return;
    }

    if (current.sessionId.isEmpty) {
      emit(current.copyWith(
        nextQuestionError: 'Phiên làm bài không hợp lệ để nộp bài!',
      ));
      return;
    }

    emit(current.copyWith(isSubmitting: true, clearNextQuestionError: true));

    final result = await submitQuizUseCase(
      sessionId: current.sessionId,
      videoTitle: event.videoTitle,
      channelName: event.channelName,
    );

    if (state is! QuizLoaded) return;
    final latest = state as QuizLoaded;

    if (result is ApiSuccess<QuizResultEntity>) {
      final quizResult = result.data;
      final verifiedMap = {
        for (final v in quizResult.verifiedAnswers)
          if (v.questionId.isNotEmpty) v.questionId: v,
      };
      final updatedQuestions = latest.questions.map((q) {
        final v = verifiedMap[q.id];
        return v != null
            ? q.copyWith(
                correctAnswer: v.correctAnswer,
                explanation: v.explanation,
              )
            : q;
      }).toList();

      emit(latest.copyWith(
        questions: updatedQuestions,
        isSubmitting: false,
        isSubmitted: true,
        result: quizResult,
        showRewardModal: (quizResult.earnedXP > 0 || quizResult.earnedCoins > 0),
        clearNextQuestionError: true,
      ));
    } else if (result is ApiFailure<QuizResultEntity>) {
      // Không bao giờ chuyển sang isSubmitted = true nếu server từ chối hoặc lỗi mạng
      emit(latest.copyWith(
        isSubmitting: false,
        nextQuestionError: result.message,
      ));
    }
  }

  void _onDismissRewardModal(
    QuizDismissRewardModal event,
    Emitter<QuizState> emit,
  ) {
    if (state is QuizLoaded) {
      final current = state as QuizLoaded;
      emit(current.copyWith(showRewardModal: false));
    }
  }

  void _onRetryRequested(
    QuizRetryRequested event,
    Emitter<QuizState> emit,
  ) {
    if (state is QuizLoaded) {
      final current = state as QuizLoaded;
      emit(current.copyWith(
        currentIndex: 0,
        userAnswers: const {},
        isSubmitted: false,
        isSubmitting: false,
        isPracticeRetry: true,
        showRewardModal: false,
        clearNextQuestionError: true,
      ));
    }
  }

  void _onResetRequested(
    QuizResetRequested event,
    Emitter<QuizState> emit,
  ) {
    emit(const QuizInitial());
  }
}
