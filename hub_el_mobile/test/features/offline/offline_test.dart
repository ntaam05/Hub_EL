import 'dart:io';
import 'dart:math';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hub_el_mobile/core/network/api_result.dart';
import 'package:hub_el_mobile/features/offline/data/datasources/offline_remote_data_source.dart';
import 'package:hub_el_mobile/features/offline/data/models/offline_json.dart';
import 'package:hub_el_mobile/features/offline/data/repositories/offline_repository.dart';
import 'package:hub_el_mobile/features/offline/data/storage/offline_store.dart';
import 'package:hub_el_mobile/features/offline/domain/entities/offline_entities.dart';
import 'package:hub_el_mobile/features/offline/presentation/cubit/offline_library_cubit.dart';
import 'package:hub_el_mobile/features/offline/presentation/cubit/offline_pack_cubit.dart';
import 'package:hub_el_mobile/features/offline/presentation/screens/offline_library_screen.dart';
import 'package:hub_el_mobile/features/offline/presentation/screens/offline_pack_screen.dart';
import 'package:hub_el_mobile/features/offline/presentation/screens/offline_vocabulary_screen.dart';
import 'package:hub_el_mobile/features/offline/presentation/screens/offline_wiki_screen.dart';
import 'package:hub_el_mobile/features/offline/presentation/widgets/offline_entry_button.dart';
import 'package:hub_el_mobile/features/vocabulary/presentation/services/vocabulary_tts_service.dart';

final DateTime _now = DateTime.utc(2026, 12, 10, 8);

Map<String, Object?> _packJson({String packId = 'pack-1', DateTime? expiresAt, int questions = 3}) => {
      'packId': packId,
      'packToken': 'token-$packId',
      'issuedAt': _now.subtract(const Duration(hours: 1)).toIso8601String(),
      'expiresAt': (expiresAt ?? _now.add(const Duration(days: 7))).toIso8601String(),
      'topics': [
        {'topicId': 186, 'name': 'Phép chia số nguyên'},
      ],
      'questions': [
        for (var i = 0; i < questions; i++)
          {
            'questionId': 400 + i,
            'questionText': 'Câu hỏi số ${i + 1}?',
            'options': ['A$i', 'B$i', 'C$i', 'D$i'],
            'topicId': 186,
            'topicName': 'Phép chia số nguyên',
            'difficulty': 3,
            'correctIndex': i % 4,
            'explanation': 'Giải thích $i',
          },
      ],
    };

final Map<String, Object?> _wikiJson = {
  'cardId': 7,
  'title': 'Albert Einstein',
  'rarity': 'SR',
  'imageUrl': null,
  'totalStars': 3,
  'currentStar': 1,
  'isCompleted': false,
  'hasLesson': true,
  'version': 'v1',
  'lesson': {
    'simplifiedText': 'Einstein was a physicist.',
    'vocabularies': [
      {'word': 'physicist', 'pos': 'noun', 'meaning': 'nhà vật lý', 'englishDesc': null, 'language': 'en'},
    ],
    'quizzes': [
      {
        'type': 'multiple_choice',
        'answerMode': 'CHOICE',
        'question': 'Einstein was a ...',
        'options': ['doctor', 'physicist', 'painter'],
        'correctAnswers': ['physicist'],
        'explanation': 'Ông là nhà vật lý.',
      },
      {
        'type': 'fill_blank',
        'question': 'Điền từ: a ___ studies physics',
        'options': [],
        'correctAnswers': ['Physicist'],
        'explanation': '',
      },
      {'type': 'guess_meaning', 'question': 'Không có đáp án', 'options': ['a'], 'correctAnswers': []},
    ],
  },
};

final Map<String, Object?> _vocabJson = {
  'version': 'abc',
  'count': 5,
  'items': [
    for (final pair in const [
      ['apple', 'quả táo'],
      ['book', 'quyển sách'],
      ['cat', 'con mèo'],
      ['dog', 'con chó'],
      ['egg', 'quả trứng'],
    ])
      {'id': pair[0].length, 'word': pair[0], 'meaning': pair[1], 'cardId': 7, 'cardTitle': 'Albert Einstein'},
    {'id': 99, 'word': '', 'meaning': 'bỏ qua', 'cardId': 7, 'cardTitle': 'x'},
  ],
};

class MemoryOfflineStore extends OfflineStore {
  final Map<String, Map<String, dynamic>> files = {};
  bool failWrites = false;

  MemoryOfflineStore([String userId = 'user-1'])
      : super(rootProvider: () async => Directory.systemTemp, userId: userId);

  @override
  Future<Map<String, dynamic>?> read(String relativePath) async {
    final data = files[relativePath];
    return data == null ? null : Map<String, dynamic>.from(data);
  }

  @override
  Future<void> write(String relativePath, Map<String, dynamic> data) async {
    if (failWrites) throw const FileSystemException('full');
    files[relativePath] = OfflineJsonRoundTrip.copy(data);
  }

  @override
  Future<void> delete(String relativePath) async => files.remove(relativePath);

  @override
  Future<List<String>> list(String folder) async =>
      files.keys.where((k) => k.startsWith('$folder/')).map((k) => k.substring(folder.length + 1)).toList()..sort();

  @override
  Future<int> sizeInBytes() async => files.length * 100;

  @override
  Future<void> clear() async => files.clear();

  @override
  Future<void> removeOtherUsers() async {}

  @override
  Future<bool> hasContent() async => files.keys.any((k) => k != 'queue' && k != 'manifest');
}

abstract class OfflineJsonRoundTrip {
  static Map<String, dynamic> copy(Map<String, dynamic> data) {
    dynamic clone(dynamic v) {
      if (v is Map) return v.map((k, value) => MapEntry(k.toString(), clone(value)));
      if (v is List) return v.map(clone).toList();
      return v;
    }

    return Map<String, dynamic>.from(clone(data) as Map);
  }
}

class FakeRemote implements IOfflineRemoteDataSource {
  bool online = true;
  ApiResult<OfflineManifest>? manifestResult;
  ApiResult<PracticePack> Function()? packResult;
  ApiResult<List<SyncOperationResult>> Function(List<PendingOperation> ops)? syncHandler;
  final List<List<PendingOperation>> syncCalls = [];
  int packCalls = 0;

  @override
  Future<bool> ping() async => online;

  @override
  Future<ApiResult<OfflineManifest>> getManifest() async =>
      manifestResult ??
      ApiSuccess(OfflineJson.manifest({
        'generatedAt': _now.toIso8601String(),
        'wikiCards': [
          {..._wikiJson}..remove('lesson'),
          {'cardId': 8, 'title': 'Marie Curie', 'rarity': 'R', 'hasLesson': false, 'version': null},
        ],
        'vocabulary': {'count': 5, 'version': 'abc'},
        'practice': {'available': true},
      }));

  @override
  Future<ApiResult<SavedWikiCard>> getWikiCard(int cardId) async {
    if (!online) return const ApiFailure(message: 'Mất mạng', code: 'NETWORK_ERROR');
    if (cardId != 7) return const ApiFailure(message: 'Chưa có', code: 'LESSON_NOT_READY', statusCode: 409);
    return ApiSuccess(OfflineJson.wikiPackage(_wikiJson, savedAt: _now));
  }

  @override
  Future<ApiResult<SavedVocabulary>> getVocabulary() async =>
      online ? ApiSuccess(OfflineJson.vocabulary(_vocabJson, savedAt: _now)) : const ApiFailure(message: 'Mất mạng', code: 'NETWORK_ERROR');

  @override
  Future<ApiResult<PracticePack>> createPracticePack({List<int>? topicIds, int? size}) async {
    packCalls++;
    if (packResult != null) return packResult!();
    return ApiSuccess(OfflineJson.pack(_packJson(packId: 'pack-$packCalls')));
  }

  @override
  Future<ApiResult<List<SyncOperationResult>>> sync(List<PendingOperation> operations) async {
    syncCalls.add(operations);
    if (!online) return const ApiFailure(message: 'Mất mạng', code: 'NETWORK_ERROR');
    if (syncHandler != null) return syncHandler!(operations);
    return ApiSuccess([
      for (final op in operations)
        SyncOperationResult(
          opId: op.opId,
          outcome: SyncOutcome.applied,
          changes: const [
            SyncedChange(topicId: 186, name: 'Phép chia số nguyên', scoreBefore: 40, scoreAfter: 55, statusAfter: 'WEAK'),
          ],
        ),
    ]);
  }
}

class SilentTts extends VocabularyTtsService {
  final List<String> spoken = [];

  @override
  Future<void> init() async {}

  @override
  Future<bool> speak(String text, {String languageCode = 'en-US'}) async {
    spoken.add('$languageCode:$text');
    return true;
  }

  @override
  Future<void> stop() async {}
}

OfflineRepository _repo(FakeRemote remote, {MemoryOfflineStore? store, DateTime Function()? clock}) => OfflineRepository(
      store: store ?? MemoryOfflineStore(),
      remote: remote,
      clock: clock ?? () => _now,
      random: Random(1),
    );

Widget _app(Widget child) => MaterialApp(theme: ThemeData.dark(), home: child);

void main() {
  group('P10 · Lưu trữ trên máy', () {
    late Directory temp;

    setUp(() async => temp = await Directory.systemTemp.createTemp('hub_el_offline_test'));
    tearDown(() async {
      if (await temp.exists()) await temp.delete(recursive: true);
    });

    test('1. Ghi rồi đọc lại đúng dữ liệu, không để lại file tạm', () async {
      final store = OfflineStore(rootProvider: () async => temp, userId: 'user-1');
      await store.write('packs/abc', {'x': 1, 'y': 'hai'});
      expect(await store.read('packs/abc'), {'x': 1, 'y': 'hai'});
      expect(await store.list('packs'), ['abc']);
      final leftovers = await (await store.userDirectory()).list(recursive: true).where((e) => e.path.endsWith('.tmp')).toList();
      expect(leftovers, isEmpty);
      expect(await store.sizeInBytes(), greaterThan(0));
    });

    test('2. File hỏng hoặc sai phiên bản schema thì bỏ qua thay vì làm sập app', () async {
      final store = OfflineStore(rootProvider: () async => temp, userId: 'user-1');
      await store.write('manifest', {'a': 1});
      final file = File('${(await store.userDirectory()).path}${Platform.pathSeparator}manifest.json');
      await file.writeAsString('{không phải json');
      expect(await store.read('manifest'), isNull);
      await file.writeAsString('{"schema": 999, "data": {"a": 1}}');
      expect(await store.read('manifest'), isNull);
      expect(await store.read('khong-ton-tai'), isNull);
    });

    test('3. Mỗi tài khoản một thư mục; mở tài khoản khác thì xoá dữ liệu người cũ', () async {
      final a = OfflineStore(rootProvider: () async => temp, userId: 'user-a');
      final b = OfflineStore(rootProvider: () async => temp, userId: 'user-b');
      await a.write('vocabulary', {'v': 1});
      await b.write('vocabulary', {'v': 2});
      expect(await a.read('vocabulary'), {'v': 1});
      await b.removeOtherUsers();
      expect(await a.read('vocabulary'), isNull);
      expect(await b.read('vocabulary'), {'v': 2});
    });

    test('4. Tên file được làm sạch, không thoát ra ngoài thư mục người dùng', () async {
      expect(OfflineStore.safeName('../../etc'), '______etc');
      expect(OfflineStore.safeName(''), '_');
      final store = OfflineStore(rootProvider: () async => temp, userId: '../evil');
      await store.write('../x', {'ok': true});
      expect((await store.userDirectory()).path.contains('..'), isFalse);
      expect(await store.read('../x'), {'ok': true});
    });

    test('5. Chỉ có hàng đợi hoặc manifest thì chưa tính là có nội dung; xoá hết thì trống', () async {
      final store = OfflineStore(rootProvider: () async => temp, userId: 'user-1');
      expect(await store.hasContent(), isFalse);
      await store.write('queue', {'operations': []});
      await store.write('manifest', {'wikiCards': []});
      expect(await store.hasContent(), isFalse);
      await store.write('wiki/7', {'cardId': 7});
      expect(await store.hasContent(), isTrue);
      await store.clear();
      expect(await store.hasContent(), isFalse);
      expect(await store.sizeInBytes(), 0);
    });
  });

  group('P10 · Đọc JSON gói offline', () {
    test('6. Gói luyện tập bỏ câu hỏi lỗi và từ chối gói thiếu token', () {
      final raw = _packJson();
      (raw['questions'] as List).add({'questionId': 1, 'questionText': 'Lỗi', 'options': ['a', 'b'], 'correctIndex': 5});
      final pack = OfflineJson.pack(raw);
      expect(pack.questions, hasLength(3));
      expect(pack.questions.first.correctIndex, 0);
      expect(() => OfflineJson.pack({'packId': 'x'}), throwsFormatException);
    });

    test('7. Bài Wiki suy ra kiểu trả lời và bỏ câu không có đáp án', () {
      final card = OfflineJson.wikiPackage(_wikiJson);
      expect(card.meta.cardId, 7);
      expect(card.lesson.quizzes, hasLength(2));
      expect(card.lesson.quizzes[0].answerMode, LessonAnswerMode.choice);
      expect(card.lesson.quizzes[1].answerMode, LessonAnswerMode.text);
      final round = OfflineJson.wikiPackage(card.toJson());
      expect(round.lesson, card.lesson);
    });

    test('8. Chấm câu Wiki giống server: theo vị trí lựa chọn hoặc chữ, không phân biệt hoa thường', () {
      final card = OfflineJson.wikiPackage(_wikiJson);
      final choice = card.lesson.quizzes[0];
      final text = card.lesson.quizzes[1];
      expect(choice.grade(1), isTrue);
      expect(choice.grade(0), isFalse);
      expect(choice.grade(9), isFalse);
      expect(text.grade('  physicist '), isTrue);
      expect(text.grade(''), isFalse);
      expect(text.grade(null), isFalse);
    });

    test('9. Kết quả đồng bộ đọc đủ 4 trạng thái', () {
      final results = OfflineJson.syncResults({
        'results': [
          {'opId': 'a', 'status': 'APPLIED', 'result': {'changes': [{'topicId': 1, 'name': 'X', 'scoreBefore': 10, 'scoreAfter': 20, 'statusAfter': 'WEAK'}]}},
          {'opId': 'b', 'status': 'DUPLICATE'},
          {'opId': 'c', 'status': 'REJECTED', 'code': 'TOKEN_EXPIRED'},
          {'opId': 'd', 'status': 'RETRY'},
        ],
      });
      expect(results.map((r) => r.outcome), [SyncOutcome.applied, SyncOutcome.duplicate, SyncOutcome.rejected, SyncOutcome.retry]);
      expect(results.first.changes.single.delta, 10);
    });

    test('10. Thao tác chờ đồng bộ gửi đủ câu, câu bỏ trống là null', () {
      final op = PendingOperation(
        opId: 'off-1',
        packId: 'p',
        packToken: 't',
        answers: const {1: 2, 2: null},
        completedAt: _now,
      );
      final request = op.toRequest();
      expect(request['type'], 'PRACTICE_RESULT');
      expect(request['answers'], [
        {'questionId': 1, 'selectedIndex': 2},
        {'questionId': 2, 'selectedIndex': null},
      ]);
      final round = OfflineJson.pendingOperation(op.toJson());
      expect(round.answers, op.answers);
      final later = op.retryLater(_now, 'lỗi').retryLater(_now, 'lỗi');
      expect(later.attempts, 2);
      expect(later.nextAttemptAt, _now.add(const Duration(seconds: 60)));
      expect(later.isDueAt(_now), isFalse);
    });
  });

  group('P10 · Hàng đợi đồng bộ', () {
    test('11. Làm xong gói thì chấm tại máy và xếp đúng một thao tác vào hàng đợi', () async {
      final remote = FakeRemote()..online = false;
      final repo = _repo(remote);
      final saved = (await repo.downloadPracticePack() as ApiSuccess<SavedPack>).data;
      final done = await repo.completePack(saved.pack.packId, {400: 0, 401: 0});
      expect(done!.attempt!.correctCount, 1);
      expect(done.attempt!.totalQuestions, 3);
      expect(done.syncStatus, PackSyncStatus.pending);
      await repo.completePack(saved.pack.packId, {400: 0});
      final queue = await repo.pendingOperations();
      expect(queue, hasLength(1));
      expect(queue.single.answers, {400: 0, 401: 0, 402: null});
      expect(queue.single.opId, startsWith('off-'));
    });

    test('12. Mất mạng: giữ nguyên hàng đợi và hẹn thử lại sau', () async {
      final remote = FakeRemote()..online = false;
      final repo = _repo(remote);
      final saved = (await repo.downloadPracticePack() as ApiSuccess<SavedPack>).data;
      await repo.completePack(saved.pack.packId, {400: 0});
      final summary = await repo.flush();
      expect(summary.remaining, 1);
      expect(summary.reachedServer, isFalse);
      final op = (await repo.pendingOperations()).single;
      expect(op.attempts, 1);
      expect(op.isDueAt(_now), isFalse);
      remote.online = true;
      expect((await repo.flush()).applied, 0);
      expect((await repo.flush(force: true)).applied, 1);
    });

    test('13. APPLIED và DUPLICATE xoá khỏi hàng đợi; gói được đánh dấu đã đồng bộ kèm thay đổi điểm', () async {
      final remote = FakeRemote();
      final repo = _repo(remote);
      final a = (await repo.downloadPracticePack() as ApiSuccess<SavedPack>).data;
      final b = (await repo.downloadPracticePack() as ApiSuccess<SavedPack>).data;
      await repo.completePack(a.pack.packId, {400: 0});
      await repo.completePack(b.pack.packId, {400: 1});
      remote.syncHandler = (ops) => ApiSuccess([
            SyncOperationResult(opId: ops[0].opId, outcome: SyncOutcome.applied, changes: const [
              SyncedChange(topicId: 186, name: 'X', scoreBefore: 30, scoreAfter: 45, statusAfter: 'WEAK'),
            ]),
            SyncOperationResult(opId: ops[1].opId, outcome: SyncOutcome.duplicate),
          ]);
      final summary = await repo.flush(force: true);
      expect(summary.applied, 2);
      expect(await repo.pendingCount(), 0);
      final syncedA = await repo.savedPack(a.pack.packId);
      expect(syncedA!.syncStatus, PackSyncStatus.synced);
      expect(syncedA.changes.single.scoreAfter, 45);
      expect((await repo.savedPack(b.pack.packId))!.syncStatus, PackSyncStatus.synced);
    });

    test('14. REJECTED bỏ khỏi hàng đợi và ghi lý do; RETRY và thiếu kết quả thì giữ lại', () async {
      final remote = FakeRemote();
      final repo = _repo(remote);
      final ids = <String>[];
      for (var i = 0; i < 3; i++) {
        final p = (await repo.downloadPracticePack() as ApiSuccess<SavedPack>).data;
        ids.add(p.pack.packId);
        await repo.completePack(p.pack.packId, {400: 0});
      }
      remote.syncHandler = (ops) => ApiSuccess([
            SyncOperationResult(opId: ops[0].opId, outcome: SyncOutcome.rejected, code: 'TOKEN_EXPIRED'),
            SyncOperationResult(opId: ops[1].opId, outcome: SyncOutcome.retry, code: 'IN_PROGRESS'),
          ]);
      final summary = await repo.flush(force: true);
      expect(summary.rejected, 1);
      expect(summary.remaining, 2);
      final rejected = await repo.savedPack(ids[0]);
      expect(rejected!.syncStatus, PackSyncStatus.rejected);
      expect(rejected.syncMessage, contains('hết hạn'));
      expect((await repo.pendingOperations()).every((op) => op.attempts == 1), isTrue);
    });

    test('15. Gửi theo lô tối đa 20 thao tác', () async {
      final remote = FakeRemote();
      final repo = _repo(remote);
      for (var i = 0; i < 25; i++) {
        final p = (await repo.downloadPracticePack() as ApiSuccess<SavedPack>).data;
        await repo.completePack(p.pack.packId, {400: 0});
      }
      final summary = await repo.flush(force: true);
      expect(remote.syncCalls.map((c) => c.length), [20, 5]);
      expect(summary.applied, 25);
      expect(await repo.pendingCount(), 0);
    });

    test('16. Hai lần đồng bộ cùng lúc chỉ gửi một lần', () async {
      final remote = FakeRemote();
      final repo = _repo(remote);
      final p = (await repo.downloadPracticePack() as ApiSuccess<SavedPack>).data;
      await repo.completePack(p.pack.packId, {400: 0});
      final results = await Future.wait([repo.flush(force: true), repo.flush(force: true)]);
      expect(remote.syncCalls, hasLength(1));
      expect(results[0], results[1]);
    });

    test('17. Lỗi 4xx lặp lại nhiều lần thì bỏ thao tác để hàng đợi không kẹt mãi', () async {
      final remote = FakeRemote()
        ..syncHandler = (_) => const ApiFailure(message: 'Sai dữ liệu', code: 'VALIDATION_ERROR', statusCode: 400);
      final repo = _repo(remote);
      final p = (await repo.downloadPracticePack() as ApiSuccess<SavedPack>).data;
      await repo.completePack(p.pack.packId, {400: 0});
      for (var i = 0; i < 4; i++) {
        await repo.flush(force: true);
        expect(await repo.pendingCount(), 1);
      }
      final summary = await repo.flush(force: true);
      expect(summary.rejected, 1);
      expect(await repo.pendingCount(), 0);
      expect((await repo.savedPack(p.pack.packId))!.syncStatus, PackSyncStatus.rejected);
    });

    test('18. Xoá gói thì xoá luôn thao tác chờ; xoá tất cả thì sạch dữ liệu', () async {
      final remote = FakeRemote()..online = false;
      final repo = _repo(remote);
      final p = (await repo.downloadPracticePack() as ApiSuccess<SavedPack>).data;
      await repo.completePack(p.pack.packId, {400: 0});
      await repo.removePack(p.pack.packId);
      expect(await repo.pendingCount(), 0);
      expect(await repo.savedPacks(), isEmpty);
      await repo.downloadVocabulary();
      await repo.clearAll();
      expect(await repo.hasContent(), isFalse);
    });

    test('19. Gói rỗng không được lưu; lỗi máy chủ được trả về nguyên mã', () async {
      final remote = FakeRemote()..packResult = () => ApiSuccess(OfflineJson.pack(_packJson(questions: 0)));
      final repo = _repo(remote);
      final empty = await repo.downloadPracticePack();
      expect((empty as ApiFailure).code, 'NO_QUESTIONS');
      remote.packResult = () => const ApiFailure(message: 'Chưa có chủ đề', code: 'NO_TOPICS', statusCode: 422);
      final failure = await repo.downloadPracticePack() as ApiFailure;
      expect(failure.code, 'NO_TOPICS');
      expect(failure.statusCode, 422);
      expect(await repo.savedPacks(), isEmpty);
    });
  });

  group('P11 · Cubit', () {
    test('20. Kho offline: mất mạng thì báo offline và vẫn đọc dữ liệu đã lưu', () async {
      final remote = FakeRemote();
      final repo = _repo(remote);
      await repo.downloadVocabulary();
      remote.online = false;
      final cubit = OfflineLibraryCubit(repository: repo);
      await cubit.load();
      expect(cubit.state.network, NetworkState.offline);
      expect(cubit.state.vocabulary!.items, hasLength(5));
      await cubit.close();
    });

    test('21. Kho offline: có mạng thì lấy manifest, tự đồng bộ và nhận ra bản cập nhật', () async {
      final remote = FakeRemote()..online = false;
      final repo = _repo(remote);
      final p = (await repo.downloadPracticePack() as ApiSuccess<SavedPack>).data;
      await repo.completePack(p.pack.packId, {400: 0});
      await repo.store.write('wiki/7', {...OfflineJson.wikiPackage(_wikiJson).toJson(), 'version': 'v0'});
      remote.online = true;
      final cubit = OfflineLibraryCubit(repository: repo);
      await cubit.load();
      expect(cubit.state.network, NetworkState.online);
      expect(cubit.state.manifest!.wikiCards, hasLength(2));
      expect(cubit.state.pendingCount, 0);
      expect(cubit.state.hasUpdate(cubit.state.manifest!.wikiCards.first), isTrue);
      await cubit.close();
    });

    test('22. Kho offline: lỗi ghi bộ nhớ thì báo lỗi, không treo nút', () async {
      final store = MemoryOfflineStore()..failWrites = true;
      final cubit = OfflineLibraryCubit(repository: _repo(FakeRemote(), store: store));
      await cubit.load();
      await cubit.downloadVocabulary();
      expect(cubit.state.notice!.isError, isTrue);
      expect(cubit.state.isBusy('vocabulary'), isFalse);
      await cubit.close();
    });

    test('23. Làm gói: hết hạn thì không cho làm; làm xong thì lưu và đồng bộ ngay', () async {
      final remote = FakeRemote()..packResult = () => ApiSuccess(OfflineJson.pack(_packJson(packId: 'old', expiresAt: _now)));
      final repo = _repo(remote);
      await repo.downloadPracticePack();
      final expired = OfflinePackCubit(repository: repo, packId: 'old');
      await expired.load();
      expect(expired.state.status, OfflinePackStatus.expired);
      await expired.close();

      remote.packResult = null;
      final fresh = (await repo.downloadPracticePack() as ApiSuccess<SavedPack>).data;
      final cubit = OfflinePackCubit(repository: repo, packId: fresh.pack.packId);
      await cubit.load();
      cubit.selectAnswer(400, 9);
      expect(cubit.state.answers, isEmpty);
      cubit.selectAnswer(400, 0);
      cubit.selectAnswer(401, 1);
      await cubit.finish();
      expect(cubit.state.status, OfflinePackStatus.finished);
      expect(cubit.state.saved!.attempt!.correctCount, 2);
      expect(cubit.state.saved!.syncStatus, PackSyncStatus.synced);
      await cubit.close();
    });

    test('24. Trắc nghiệm từ vựng: 4 lựa chọn khác nhau và đúng 1 đáp án', () {
      final vocab = OfflineJson.vocabulary(_vocabJson);
      expect(vocab.items, hasLength(5));
      final quiz = VocabularyQuizQuestion.build(vocab.items, Random(3));
      expect(quiz, hasLength(5));
      for (final q in quiz) {
        expect(q.options.toSet(), hasLength(4));
        expect(q.options[q.correctIndex], q.entry.meaning);
      }
      expect(VocabularyQuizQuestion.build(vocab.items.take(3).toList(), Random(3)), isEmpty);
    });
  });

  group('P11 · Giao diện', () {
    testWidgets('25. Kho offline khi mất mạng: báo offline, có bài chờ đồng bộ, khoá nút tải', (tester) async {
      tester.view.physicalSize = const Size(936, 4000);
      tester.view.devicePixelRatio = 2.6;
      addTearDown(tester.view.reset);

      final remote = FakeRemote()..online = false;
      final repo = _repo(remote);
      final p = (await repo.downloadPracticePack() as ApiSuccess<SavedPack>).data;
      await repo.completePack(p.pack.packId, {400: 0});
      await repo.downloadPracticePack();
      await repo.store.write('wiki/7', OfflineJson.wikiPackage(_wikiJson).toJson());

      await tester.pumpWidget(_app(OfflineLibraryScreen(repository: repo)));
      await tester.pumpAndSettle();

      expect(find.text('HỌC OFFLINE'), findsOneWidget);
      expect(find.text('Bạn đang offline'), findsOneWidget);
      expect(find.text('1 bài chờ đồng bộ'), findsOneWidget);
      expect(find.text('Chờ đồng bộ'), findsOneWidget);
      expect(find.text('Chưa làm'), findsOneWidget);
      expect(find.text('Albert Einstein'), findsOneWidget);
      expect(find.text('Cần có mạng để tải gói mới.'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('26. Làm gói offline: chọn đáp án, nộp bài, xem kết quả và giải thích', (tester) async {
      tester.view.physicalSize = const Size(936, 6000);
      tester.view.devicePixelRatio = 2.6;
      addTearDown(tester.view.reset);

      final remote = FakeRemote()..online = false;
      final repo = _repo(remote);
      final p = (await repo.downloadPracticePack() as ApiSuccess<SavedPack>).data;

      await tester.pumpWidget(_app(OfflinePackScreen(repository: repo, packId: p.pack.packId)));
      await tester.pumpAndSettle();
      expect(find.text('Đã trả lời 0/3 câu'), findsOneWidget);

      await tester.tap(find.text('A0'));
      await tester.tap(find.text('B1'));
      await tester.tap(find.text('C2'));
      await tester.pump();
      expect(find.text('Đã trả lời 3/3 câu'), findsOneWidget);

      await tester.tap(find.text('Nộp bài'));
      await tester.pumpAndSettle();
      expect(find.text('3/3'), findsOneWidget);
      expect(find.text('Chờ đồng bộ'), findsOneWidget);
      expect(find.text('Gửi ngay'), findsOneWidget);
      expect(find.textContaining('Giải thích 0'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('27. Bài Wiki offline: kiểm tra đáp án lựa chọn và tự luận, phát âm', (tester) async {
      tester.view.physicalSize = const Size(936, 6000);
      tester.view.devicePixelRatio = 2.6;
      addTearDown(tester.view.reset);
      final tts = SilentTts();

      await tester.pumpWidget(_app(OfflineWikiScreen(card: OfflineJson.wikiPackage(_wikiJson), ttsService: tts)));
      await tester.pumpAndSettle();
      expect(find.text('Einstein was a physicist.'), findsOneWidget);

      await tester.tap(find.text('physicist').last);
      await tester.pump();
      await tester.tap(find.text('Kiểm tra').first);
      await tester.pump();
      await tester.enterText(find.byType(TextField), 'PHYSICIST');
      await tester.tap(find.text('Kiểm tra'));
      await tester.pump();
      expect(find.text('Đúng 2/2'), findsOneWidget);

      await tester.tap(find.byTooltip('Phát âm').first);
      await tester.pump();
      expect(tts.spoken.single, 'en-US:physicist');
      expect(tester.takeException(), isNull);
    });

    testWidgets('28. Nút vào kho offline ở màn đăng nhập chỉ hiện khi có phiên và dữ liệu', (tester) async {
      await tester.pumpWidget(_app(Scaffold(body: OfflineEntryButton(resolver: () async => null))));
      await tester.pumpAndSettle();
      expect(find.text('Vào kho học offline'), findsNothing);

      await tester.pumpWidget(_app(Scaffold(body: OfflineEntryButton(key: const ValueKey('b'), resolver: () async => 'user-1'))));
      await tester.pumpAndSettle();
      expect(find.text('Vào kho học offline'), findsOneWidget);
    });

    testWidgets('29. Thẻ ghi nhớ: lật thẻ xem nghĩa và chuyển thẻ', (tester) async {
      final vocab = OfflineJson.vocabulary(_vocabJson, savedAt: _now);
      await tester.pumpWidget(_app(OfflineVocabularyScreen(
        vocabulary: vocab,
        mode: VocabularyMode.flashcards,
        ttsService: SilentTts(),
        random: Random(1),
      )));
      await tester.pumpAndSettle();
      expect(find.text('1/5'), findsOneWidget);
      expect(find.text('Chạm để xem nghĩa'), findsOneWidget);
      await tester.tap(find.text('apple'));
      await tester.pump();
      expect(find.text('quả táo'), findsOneWidget);
      await tester.tap(find.text('Tiếp'));
      await tester.pump();
      expect(find.text('2/5'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  });
}
