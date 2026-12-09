import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import '../../../../core/network/api_result.dart';
import '../../data/datasources/adaptive_remote_data_source.dart';
import '../../domain/entities/adaptive_entities.dart';
import '../../domain/repositories/adaptive_repository.dart';

enum PracticeStatus { loading, answering, submitting, finished, empty, failure }

class PracticeState extends Equatable {
  final PracticeStatus status;
  final PracticeSet? practice;
  final Map<int, int> answers;
  final PracticeResult? result;
  final String? errorMessage;
  final String? errorCode;
  final String? submitError;

  const PracticeState({
    this.status = PracticeStatus.loading,
    this.practice,
    this.answers = const {},
    this.result,
    this.errorMessage,
    this.errorCode,
    this.submitError,
  });

  int get answeredCount => answers.length;

  int get totalQuestions => practice?.questions.length ?? 0;

  bool get isComplete => totalQuestions > 0 && answeredCount == totalQuestions;

  PracticeState copyWith({
    PracticeStatus? status,
    PracticeSet? practice,
    Map<int, int>? answers,
    PracticeResult? result,
    String? errorMessage,
    String? errorCode,
    String? submitError,
    bool clearSubmitError = false,
  }) {
    return PracticeState(
      status: status ?? this.status,
      practice: practice ?? this.practice,
      answers: answers ?? this.answers,
      result: result ?? this.result,
      errorMessage: errorMessage ?? this.errorMessage,
      errorCode: errorCode ?? this.errorCode,
      submitError: clearSubmitError ? null : (submitError ?? this.submitError),
    );
  }

  @override
  List<Object?> get props => [status, practice, answers, result, errorMessage, errorCode, submitError];
}

class PracticeCubit extends Cubit<PracticeState> {
  static const int defaultSize = 10;

  final IAdaptiveRepository repository;
  final List<int>? topicIds;

  PracticeCubit({required this.repository, this.topicIds}) : super(const PracticeState());

  Future<void> start() async {
    emit(const PracticeState());
    final result = await repository.createPractice(topicIds: topicIds, size: defaultSize);
    if (isClosed) return;
    switch (result) {
      case ApiSuccess(:final data):
        if (data.questions.isEmpty) {
          emit(const PracticeState(
            status: PracticeStatus.empty,
            errorCode: AdaptiveErrorCodes.noQuestions,
            errorMessage: 'Chưa có đủ câu hỏi để luyện tập.',
          ));
          return;
        }
        emit(PracticeState(status: PracticeStatus.answering, practice: data));
      case ApiFailure(:final code, :final message):
        final isEmpty = code == AdaptiveErrorCodes.noTopics || code == AdaptiveErrorCodes.noQuestions;
        emit(PracticeState(
          status: isEmpty ? PracticeStatus.empty : PracticeStatus.failure,
          errorCode: code,
          errorMessage: message,
        ));
    }
  }

  void selectAnswer(int questionId, int optionIndex) {
    if (state.status != PracticeStatus.answering) return;
    final question = state.practice?.questions.where((q) => q.questionId == questionId).firstOrNull;
    if (question == null || optionIndex < 0 || optionIndex >= question.options.length) return;
    emit(state.copyWith(
      answers: {...state.answers, questionId: optionIndex},
      clearSubmitError: true,
    ));
  }

  Future<void> submit() async {
    final practice = state.practice;
    if (practice == null || state.status != PracticeStatus.answering || state.answers.isEmpty) return;

    emit(state.copyWith(status: PracticeStatus.submitting, clearSubmitError: true));
    final answers = practice.questions
        .map((q) => PracticeAnswer(questionId: q.questionId, selectedIndex: state.answers[q.questionId]))
        .toList();

    final result = await repository.submitPractice(practiceToken: practice.practiceToken, answers: answers);
    if (isClosed) return;
    switch (result) {
      case ApiSuccess(:final data):
        emit(state.copyWith(status: PracticeStatus.finished, result: data));
      case ApiFailure(:final code, :final message):
        if (code == AdaptiveErrorCodes.tokenExpired) {
          emit(state.copyWith(
            status: PracticeStatus.failure,
            errorCode: code,
            errorMessage: 'Bài luyện tập đã hết hạn. Hãy bắt đầu bài mới.',
          ));
          return;
        }
        emit(state.copyWith(
          status: PracticeStatus.answering,
          submitError: code == AdaptiveErrorCodes.inProgress
              ? 'Bài đang được chấm, vui lòng thử lại sau vài giây.'
              : message,
        ));
    }
  }
}
