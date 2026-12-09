import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import '../../data/repositories/offline_repository.dart';
import '../../domain/entities/offline_entities.dart';

enum OfflinePackStatus { loading, answering, saving, finished, expired, missing }

class OfflinePackState extends Equatable {
  final OfflinePackStatus status;
  final SavedPack? saved;
  final Map<int, int> answers;
  final bool isSyncing;
  final String? error;

  const OfflinePackState({
    this.status = OfflinePackStatus.loading,
    this.saved,
    this.answers = const {},
    this.isSyncing = false,
    this.error,
  });

  int get totalQuestions => saved?.pack.questions.length ?? 0;

  OfflinePackState copyWith({
    OfflinePackStatus? status,
    SavedPack? saved,
    Map<int, int>? answers,
    bool? isSyncing,
    String? error,
    bool clearError = false,
  }) {
    return OfflinePackState(
      status: status ?? this.status,
      saved: saved ?? this.saved,
      answers: answers ?? this.answers,
      isSyncing: isSyncing ?? this.isSyncing,
      error: clearError ? null : (error ?? this.error),
    );
  }

  @override
  List<Object?> get props => [status, saved, answers, isSyncing, error];
}

class OfflinePackCubit extends Cubit<OfflinePackState> {
  final OfflineRepository repository;
  final String packId;

  OfflinePackCubit({required this.repository, required this.packId}) : super(const OfflinePackState());

  Future<void> load() async {
    final saved = await repository.savedPack(packId);
    if (isClosed) return;
    if (saved == null) {
      emit(const OfflinePackState(status: OfflinePackStatus.missing));
      return;
    }
    if (saved.attempt != null) {
      emit(OfflinePackState(status: OfflinePackStatus.finished, saved: saved, answers: saved.attempt!.answers));
      return;
    }
    if (saved.pack.isExpiredAt(repository.clock())) {
      emit(OfflinePackState(status: OfflinePackStatus.expired, saved: saved));
      return;
    }
    emit(OfflinePackState(status: OfflinePackStatus.answering, saved: saved));
  }

  void selectAnswer(int questionId, int optionIndex) {
    if (state.status != OfflinePackStatus.answering) return;
    final question = state.saved?.pack.questions.where((q) => q.questionId == questionId).firstOrNull;
    if (question == null || optionIndex < 0 || optionIndex >= question.options.length) return;
    emit(state.copyWith(answers: {...state.answers, questionId: optionIndex}, clearError: true));
  }

  Future<void> finish() async {
    final saved = state.saved;
    if (saved == null || state.status != OfflinePackStatus.answering || state.answers.isEmpty) return;
    if (saved.pack.isExpiredAt(repository.clock())) {
      emit(state.copyWith(status: OfflinePackStatus.expired));
      return;
    }
    emit(state.copyWith(status: OfflinePackStatus.saving, clearError: true));
    try {
      final updated = await repository.completePack(packId, state.answers);
      if (isClosed) return;
      if (updated == null) {
        emit(const OfflinePackState(status: OfflinePackStatus.missing));
        return;
      }
      emit(state.copyWith(status: OfflinePackStatus.finished, saved: updated));
    } catch (_) {
      if (isClosed) return;
      emit(state.copyWith(status: OfflinePackStatus.answering, error: 'Không lưu được bài làm trên máy. Hãy thử lại.'));
      return;
    }
    await sync();
  }

  Future<void> sync() async {
    if (state.isSyncing || state.saved?.syncStatus != PackSyncStatus.pending) return;
    emit(state.copyWith(isSyncing: true));
    await repository.flush(force: true);
    final refreshed = await repository.savedPack(packId);
    if (isClosed) return;
    emit(state.copyWith(isSyncing: false, saved: refreshed ?? state.saved));
  }
}
