import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import '../../../../core/network/api_result.dart';
import '../../data/repositories/offline_repository.dart';
import '../../domain/entities/offline_entities.dart';

enum NetworkState { checking, online, offline }

class OfflineNotice extends Equatable {
  final int id;
  final String message;
  final bool isError;

  const OfflineNotice(this.id, this.message, {this.isError = false});

  @override
  List<Object?> get props => [id, message, isError];
}

class OfflineLibraryState extends Equatable {
  final bool isLoading;
  final NetworkState network;
  final OfflineManifest? manifest;
  final List<SavedWikiCard> wikiCards;
  final SavedVocabulary? vocabulary;
  final List<SavedPack> packs;
  final int pendingCount;
  final int storageBytes;
  final bool isSyncing;
  final Set<String> busy;
  final OfflineNotice? notice;

  const OfflineLibraryState({
    this.isLoading = true,
    this.network = NetworkState.checking,
    this.manifest,
    this.wikiCards = const [],
    this.vocabulary,
    this.packs = const [],
    this.pendingCount = 0,
    this.storageBytes = 0,
    this.isSyncing = false,
    this.busy = const {},
    this.notice,
  });

  bool get isOnline => network == NetworkState.online;

  bool isBusy(String key) => busy.contains(key);

  SavedWikiCard? savedCard(int cardId) {
    for (final card in wikiCards) {
      if (card.meta.cardId == cardId) return card;
    }
    return null;
  }

  bool hasUpdate(WikiCardMeta remote) {
    final saved = savedCard(remote.cardId);
    return saved != null && remote.version != null && saved.meta.version != remote.version;
  }

  bool get vocabularyHasUpdate {
    final remoteVersion = manifest?.vocabularyVersion;
    return vocabulary != null && remoteVersion != null && vocabulary!.version != remoteVersion;
  }

  OfflineLibraryState copyWith({
    bool? isLoading,
    NetworkState? network,
    OfflineManifest? manifest,
    List<SavedWikiCard>? wikiCards,
    SavedVocabulary? vocabulary,
    bool clearVocabulary = false,
    List<SavedPack>? packs,
    int? pendingCount,
    int? storageBytes,
    bool? isSyncing,
    Set<String>? busy,
    OfflineNotice? notice,
  }) {
    return OfflineLibraryState(
      isLoading: isLoading ?? this.isLoading,
      network: network ?? this.network,
      manifest: manifest ?? this.manifest,
      wikiCards: wikiCards ?? this.wikiCards,
      vocabulary: clearVocabulary ? null : (vocabulary ?? this.vocabulary),
      packs: packs ?? this.packs,
      pendingCount: pendingCount ?? this.pendingCount,
      storageBytes: storageBytes ?? this.storageBytes,
      isSyncing: isSyncing ?? this.isSyncing,
      busy: busy ?? this.busy,
      notice: notice ?? this.notice,
    );
  }

  @override
  List<Object?> get props => [
        isLoading,
        network,
        manifest,
        wikiCards,
        vocabulary,
        packs,
        pendingCount,
        storageBytes,
        isSyncing,
        busy,
        notice,
      ];
}

class OfflineLibraryCubit extends Cubit<OfflineLibraryState> {
  final OfflineRepository repository;
  int _noticeId = 0;

  OfflineLibraryCubit({required this.repository}) : super(const OfflineLibraryState());

  Future<void> load() async {
    await _reloadLocal();
    if (isClosed) return;
    emit(state.copyWith(isLoading: false));
    await checkConnection();
  }

  Future<void> checkConnection() async {
    if (isClosed) return;
    emit(state.copyWith(network: NetworkState.checking));
    final online = await repository.isOnline();
    if (isClosed) return;
    emit(state.copyWith(network: online ? NetworkState.online : NetworkState.offline));
    if (!online) return;

    final manifestResult = await repository.refreshManifest();
    if (isClosed) return;
    if (manifestResult case ApiSuccess(:final data)) {
      emit(state.copyWith(manifest: data));
      await _reloadLocal();
      if (isClosed) return;
    } else if (manifestResult case ApiFailure(:final message) when !OfflineRepository.isNetworkFailure(manifestResult)) {
      _notify(message, isError: true);
    }
    if (state.pendingCount > 0) await syncNow(silent: true);
  }

  Future<void> syncNow({bool silent = false}) async {
    if (state.isSyncing) return;
    emit(state.copyWith(isSyncing: true));
    final summary = await repository.flush(force: !silent);
    if (isClosed) return;
    await _reloadLocal();
    if (isClosed) return;
    emit(state.copyWith(
      isSyncing: false,
      network: summary.reachedServer
          ? NetworkState.online
          : (summary.errorMessage != null ? NetworkState.offline : state.network),
    ));
    if (summary.applied > 0) {
      _notify('Đã đồng bộ ${summary.applied} bài luyện tập.');
    }
    if (summary.rejected > 0) {
      _notify('${summary.rejected} bài không được máy chủ nhận. Xem chi tiết trong từng gói.', isError: true);
    }
    if (!silent && summary.applied == 0 && summary.rejected == 0) {
      _notify(
        summary.errorMessage != null
            ? 'Chưa đồng bộ được. Ứng dụng sẽ thử lại khi có mạng.'
            : 'Không có bài nào chờ đồng bộ.',
        isError: summary.errorMessage != null,
      );
    }
  }

  Future<void> downloadWikiCard(int cardId) async {
    await _busy('wiki:$cardId', () async {
      final result = await repository.downloadWikiCard(cardId);
      if (result case ApiFailure(:final message, :final code)) {
        _notify(code == 'LESSON_NOT_READY' ? 'Thẻ này chưa có bài học. Hãy học thẻ một lần khi có mạng.' : message, isError: true);
      } else {
        _notify('Đã lưu thẻ để học offline.');
      }
    });
  }

  Future<void> removeWikiCard(int cardId) async {
    await _busy('wiki:$cardId', () => repository.removeWikiCard(cardId));
  }

  Future<void> downloadVocabulary() async {
    await _busy('vocabulary', () async {
      final result = await repository.downloadVocabulary();
      switch (result) {
        case ApiSuccess(:final data):
          _notify(data.items.isEmpty ? 'Kho từ vựng của bạn đang trống.' : 'Đã lưu ${data.items.length} từ vựng.');
        case ApiFailure(:final message):
          _notify(message, isError: true);
      }
    });
  }

  Future<void> removeVocabulary() async {
    await _busy('vocabulary', () => repository.removeVocabulary());
  }

  Future<void> downloadPracticePack() async {
    await _busy('pack', () async {
      final result = await repository.downloadPracticePack();
      switch (result) {
        case ApiSuccess(:final data):
          _notify('Đã tải gói ${data.pack.questions.length} câu. Hạn làm bài: 7 ngày.');
        case ApiFailure(:final message, :final code):
          final friendly = switch (code) {
            'NO_TOPICS' => 'Bạn chưa có chủ đề nào cần luyện. Hãy làm thêm quiz video.',
            'NO_QUESTIONS' => 'Chưa có đủ câu hỏi để tạo gói luyện tập.',
            'FEATURE_DISABLED' => 'Tính năng luyện tập chưa được bật trên máy chủ.',
            _ => message,
          };
          _notify(friendly, isError: true);
      }
    });
  }

  Future<void> removePack(String packId) async {
    await _busy('pack:$packId', () => repository.removePack(packId));
  }

  Future<void> clearAll() async {
    await _busy('all', () => repository.clearAll());
    _notify('Đã xoá toàn bộ dữ liệu offline.');
  }

  Future<void> refreshLocal() => _reloadLocal();

  Future<void> _busy(String key, Future<void> Function() action) async {
    if (state.isBusy(key)) return;
    emit(state.copyWith(busy: {...state.busy, key}));
    try {
      await action();
    } catch (_) {
      _notify('Không lưu được dữ liệu trên máy. Hãy kiểm tra bộ nhớ trống.', isError: true);
    }
    if (isClosed) return;
    await _reloadLocal();
    if (isClosed) return;
    emit(state.copyWith(busy: {...state.busy}..remove(key)));
  }

  Future<void> _reloadLocal() async {
    final List<Object?> results;
    try {
      results = await Future.wait<Object?>([
        repository.savedWikiCards(),
        repository.savedVocabulary(),
        repository.savedPacks(),
        repository.pendingCount(),
        repository.storageSize(),
        repository.cachedManifest(),
      ]);
    } catch (_) {
      _notify('Không đọc được dữ liệu offline trên máy.', isError: true);
      return;
    }
    if (isClosed) return;
    emit(state.copyWith(
      wikiCards: results[0] as List<SavedWikiCard>,
      vocabulary: results[1] as SavedVocabulary?,
      clearVocabulary: results[1] == null,
      packs: results[2] as List<SavedPack>,
      pendingCount: results[3] as int,
      storageBytes: results[4] as int,
      manifest: state.manifest ?? results[5] as OfflineManifest?,
    ));
  }

  void _notify(String message, {bool isError = false}) {
    if (isClosed) return;
    emit(state.copyWith(notice: OfflineNotice(++_noticeId, message, isError: isError)));
  }
}
