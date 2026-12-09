import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import '../../../../core/network/api_result.dart';
import '../../domain/entities/adaptive_entities.dart';
import '../../domain/repositories/adaptive_repository.dart';

enum TopicHistoryStatus { loading, success, failure }

class TopicHistoryState extends Equatable {
  final TopicHistoryStatus status;
  final TopicHistory? history;
  final String? errorMessage;

  const TopicHistoryState({
    this.status = TopicHistoryStatus.loading,
    this.history,
    this.errorMessage,
  });

  @override
  List<Object?> get props => [status, history, errorMessage];
}

class TopicHistoryCubit extends Cubit<TopicHistoryState> {
  final IAdaptiveRepository repository;
  final int topicId;

  TopicHistoryCubit({required this.repository, required this.topicId}) : super(const TopicHistoryState());

  Future<void> load() async {
    emit(TopicHistoryState(history: state.history));
    final result = await repository.getTopicHistory(topicId);
    if (isClosed) return;
    switch (result) {
      case ApiSuccess(:final data):
        emit(TopicHistoryState(status: TopicHistoryStatus.success, history: data));
      case ApiFailure(:final message):
        emit(TopicHistoryState(status: TopicHistoryStatus.failure, errorMessage: message));
    }
  }
}
