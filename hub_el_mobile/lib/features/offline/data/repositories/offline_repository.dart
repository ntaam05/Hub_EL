import 'dart:async';
import 'dart:math';
import '../../../../core/network/api_result.dart';
import '../../domain/entities/offline_entities.dart';
import '../datasources/offline_remote_data_source.dart';
import '../models/offline_json.dart';
import '../storage/offline_store.dart';

class OfflineRepository {
  static const int batchSize = 20;
  static const int defaultPackSize = 10;
  static const Set<String> networkCodes = {
    'NO_INTERNET',
    'CONNECTION_TIMEOUT',
    'NETWORK_ERROR',
    'UNKNOWN_DIO_ERROR',
    'REQUEST_CANCELLED',
  };

  final OfflineStore store;
  final IOfflineRemoteDataSource remote;
  final DateTime Function() clock;
  final Random _random;
  Future<SyncSummary>? _flushing;

  OfflineRepository({
    required this.store,
    required this.remote,
    DateTime Function()? clock,
    Random? random,
  })  : clock = clock ?? DateTime.now,
        _random = random ?? Random.secure();

  String get userId => store.userId;

  static bool isNetworkFailure(ApiFailure failure) =>
      networkCodes.contains(failure.code) || (failure.statusCode == null && failure.code != 'PARSE_ERROR');

  Future<bool> isOnline() => remote.ping();

  Future<void> prepare() => store.removeOtherUsers();

  Future<OfflineManifest?> cachedManifest() async {
    final data = await store.read('manifest');
    if (data == null) return null;
    try {
      return OfflineJson.manifest(data);
    } catch (_) {
      return null;
    }
  }

  Future<ApiResult<OfflineManifest>> refreshManifest() async {
    final result = await remote.getManifest();
    if (result case ApiSuccess(:final data)) {
      try {
        await store.write('manifest', data.toJson());
      } catch (_) {}
    }
    return result;
  }

  Future<List<SavedWikiCard>> savedWikiCards() async {
    final cards = <SavedWikiCard>[];
    for (final name in await store.list('wiki')) {
      final data = await store.read('wiki/$name');
      if (data == null) continue;
      try {
        cards.add(OfflineJson.wikiPackage(data));
      } catch (_) {
        continue;
      }
    }
    cards.sort((a, b) => b.savedAt.compareTo(a.savedAt));
    return cards;
  }

  Future<SavedWikiCard?> savedWikiCard(int cardId) async {
    final data = await store.read('wiki/$cardId');
    if (data == null) return null;
    try {
      return OfflineJson.wikiPackage(data);
    } catch (_) {
      return null;
    }
  }

  Future<ApiResult<SavedWikiCard>> downloadWikiCard(int cardId) async {
    final result = await remote.getWikiCard(cardId);
    if (result case ApiSuccess(:final data)) {
      await store.write('wiki/${data.meta.cardId}', data.toJson());
    }
    return result;
  }

  Future<void> removeWikiCard(int cardId) => store.delete('wiki/$cardId');

  Future<SavedVocabulary?> savedVocabulary() async {
    final data = await store.read('vocabulary');
    if (data == null) return null;
    try {
      return OfflineJson.vocabulary(data);
    } catch (_) {
      return null;
    }
  }

  Future<ApiResult<SavedVocabulary>> downloadVocabulary() async {
    final result = await remote.getVocabulary();
    if (result case ApiSuccess(:final data)) {
      await store.write('vocabulary', data.toJson());
    }
    return result;
  }

  Future<void> removeVocabulary() => store.delete('vocabulary');

  Future<List<SavedPack>> savedPacks() async {
    final packs = <SavedPack>[];
    for (final name in await store.list('packs')) {
      final data = await store.read('packs/$name');
      if (data == null) continue;
      try {
        packs.add(OfflineJson.savedPack(data));
      } catch (_) {
        continue;
      }
    }
    packs.sort((a, b) => b.savedAt.compareTo(a.savedAt));
    return packs;
  }

  Future<SavedPack?> savedPack(String packId) async {
    final data = await store.read('packs/$packId');
    if (data == null) return null;
    try {
      return OfflineJson.savedPack(data);
    } catch (_) {
      return null;
    }
  }

  Future<ApiResult<SavedPack>> downloadPracticePack({List<int>? topicIds, int size = defaultPackSize}) async {
    final result = await remote.createPracticePack(topicIds: topicIds, size: size);
    switch (result) {
      case ApiSuccess(:final data):
        if (data.questions.isEmpty) {
          return const ApiFailure(message: 'Chưa có đủ câu hỏi để tạo gói luyện tập.', code: 'NO_QUESTIONS');
        }
        final saved = SavedPack(pack: data, savedAt: clock());
        await _writePack(saved);
        return ApiSuccess(saved);
      case ApiFailure(:final message, :final code, :final statusCode):
        return ApiFailure(message: message, code: code, statusCode: statusCode);
    }
  }

  Future<void> removePack(String packId) async {
    await store.delete('packs/$packId');
    final queue = await pendingOperations();
    final kept = queue.where((op) => op.packId != packId).toList();
    if (kept.length != queue.length) await _writeQueue(kept);
  }

  Future<SavedPack?> completePack(String packId, Map<int, int> answers) async {
    final saved = await savedPack(packId);
    if (saved == null) return null;
    if (saved.attempt != null) return saved;

    final now = clock();
    final questions = saved.pack.questions;
    final correct = questions.where((q) => answers[q.questionId] == q.correctIndex).length;
    final attempt = PackAttempt(
      answers: {
        for (final q in questions)
          if (answers[q.questionId] != null) q.questionId: answers[q.questionId]!,
      },
      completedAt: now,
      correctCount: correct,
      totalQuestions: questions.length,
    );
    final updated = saved.copyWith(attempt: attempt, syncStatus: PackSyncStatus.pending, clearSyncMessage: true);
    await _writePack(updated);

    final queue = await pendingOperations();
    if (!queue.any((op) => op.packId == packId)) {
      queue.add(PendingOperation(
        opId: _newOpId(),
        packId: packId,
        packToken: saved.pack.packToken,
        answers: {for (final q in questions) q.questionId: answers[q.questionId]},
        completedAt: now,
      ));
      await _writeQueue(queue);
    }
    return updated;
  }

  Future<List<PendingOperation>> pendingOperations() async {
    final data = await store.read('queue');
    if (data == null) return [];
    final ops = <PendingOperation>[];
    final seen = <String>{};
    for (final raw in (data['operations'] is List ? data['operations'] as List : const [])) {
      try {
        final op = OfflineJson.pendingOperation(raw);
        if (seen.add(op.opId)) ops.add(op);
      } catch (_) {
        continue;
      }
    }
    return ops;
  }

  Future<int> pendingCount() async => (await pendingOperations()).length;

  Future<SyncSummary> flush({bool force = false}) {
    final running = _flushing;
    if (running != null) return running;
    final future = _flush(force)
        .catchError((Object _) => const SyncSummary(errorMessage: 'Không đọc hoặc ghi được dữ liệu trên máy.'))
        .whenComplete(() => _flushing = null);
    _flushing = future;
    return future;
  }

  Future<SyncSummary> _flush(bool force) async {
    final now = clock();
    final queue = await pendingOperations();
    final due = queue.where((op) => force || op.isDueAt(now)).toList();
    if (due.isEmpty) return SyncSummary(remaining: queue.length);

    final byId = {for (final op in queue) op.opId: op};
    var applied = 0;
    var rejected = 0;
    var reached = false;
    String? error;

    for (var start = 0; start < due.length; start += batchSize) {
      final batch = due.sublist(start, min(start + batchSize, due.length));
      final result = await remote.sync(batch);
      switch (result) {
        case ApiFailure(:final message, :final statusCode):
          error = message;
          final permanent = statusCode != null && statusCode >= 400 && statusCode < 500 && statusCode != 401 && statusCode != 404 && statusCode != 429;
          for (final op in batch) {
            if (permanent && op.attempts >= 4) {
              byId.remove(op.opId);
              rejected++;
              await _updatePack(op.packId, (p) => p.copyWith(syncStatus: PackSyncStatus.rejected, syncMessage: message));
            } else {
              byId[op.opId] = op.retryLater(now, message);
            }
          }
          if (!permanent) {
            for (final op in due.skip(start + batch.length)) {
              byId[op.opId] = op.retryLater(now, message);
            }
            await _writeQueue(byId.values.toList());
            return SyncSummary(
              applied: applied,
              rejected: rejected,
              remaining: byId.length,
              reachedServer: reached || statusCode != null,
              errorMessage: error,
            );
          }
        case ApiSuccess(:final data):
          reached = true;
          final results = {for (final r in data) r.opId: r};
          for (final op in batch) {
            final r = results[op.opId];
            if (r == null) {
              byId[op.opId] = op.retryLater(now, 'Máy chủ chưa trả kết quả.');
              continue;
            }
            switch (r.outcome) {
              case SyncOutcome.applied:
              case SyncOutcome.duplicate:
                byId.remove(op.opId);
                applied++;
                await _updatePack(
                  op.packId,
                  (p) => p.copyWith(
                    syncStatus: PackSyncStatus.synced,
                    clearSyncMessage: true,
                    changes: r.changes.isNotEmpty ? r.changes : p.changes,
                  ),
                );
              case SyncOutcome.rejected:
                byId.remove(op.opId);
                rejected++;
                await _updatePack(
                  op.packId,
                  (p) => p.copyWith(syncStatus: PackSyncStatus.rejected, syncMessage: _rejectMessage(r)),
                );
              case SyncOutcome.retry:
                byId[op.opId] = op.retryLater(now, r.message ?? r.code);
            }
          }
      }
    }

    await _writeQueue(byId.values.toList());
    return SyncSummary(
      applied: applied,
      rejected: rejected,
      remaining: byId.length,
      reachedServer: reached,
      errorMessage: error,
    );
  }

  String _rejectMessage(SyncOperationResult result) {
    switch (result.code) {
      case 'TOKEN_EXPIRED':
      case 'INVALID_TIME':
        return 'Bài làm sau khi gói hết hạn nên không được tính.';
      case 'NO_TOPICS':
      case 'NO_QUESTIONS':
        return 'Chủ đề trong gói không còn để tính điểm.';
      default:
        return result.message ?? 'Máy chủ không nhận kết quả này.';
    }
  }

  Future<int> storageSize() => store.sizeInBytes();

  Future<bool> hasContent() => store.hasContent();

  Future<void> clearAll() async {
    _flushing = null;
    await store.clear();
  }

  Future<void> _writePack(SavedPack pack) => store.write('packs/${pack.pack.packId}', pack.toJson());

  Future<void> _updatePack(String packId, SavedPack Function(SavedPack) update) async {
    final current = await savedPack(packId);
    if (current == null) return;
    await _writePack(update(current));
  }

  Future<void> _writeQueue(List<PendingOperation> ops) =>
      store.write('queue', {'operations': ops.map((o) => o.toJson()).toList()});

  String _newOpId() {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    final suffix = List.generate(24, (_) => chars[_random.nextInt(chars.length)]).join();
    return 'off-$suffix';
  }
}
