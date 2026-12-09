import 'package:dio/dio.dart';
import '../../../../core/errors/app_exceptions.dart';
import '../../../../core/network/api_result.dart';
import '../../../../core/network/dio_client.dart';
import '../../../adaptive/data/datasources/adaptive_remote_data_source.dart';
import '../../domain/entities/offline_entities.dart';
import '../models/offline_json.dart';

abstract class OfflineEndpoints {
  static const String ping = '/api/v1/ping';
  static const String manifest = '/api/v1/offline/manifest';
  static String wiki(int cardId) => '/api/v1/offline/wiki/$cardId';
  static const String vocabulary = '/api/v1/offline/vocabulary';
  static const String practicePack = '/api/v1/offline/practice-pack';
  static const String sync = '/api/v1/offline/sync';
}

abstract class IOfflineRemoteDataSource {
  Future<bool> ping();

  Future<ApiResult<OfflineManifest>> getManifest();

  Future<ApiResult<SavedWikiCard>> getWikiCard(int cardId);

  Future<ApiResult<SavedVocabulary>> getVocabulary();

  Future<ApiResult<PracticePack>> createPracticePack({List<int>? topicIds, int? size});

  Future<ApiResult<List<SyncOperationResult>>> sync(List<PendingOperation> operations);
}

class OfflineRemoteDataSource implements IOfflineRemoteDataSource {
  static const Duration pingTimeout = Duration(seconds: 5);

  final DioClient dioClient;

  OfflineRemoteDataSource({required this.dioClient});

  static final Options _options = Options(
    validateStatus: (status) => status != null && status < 500 && status != 401 && status != 403,
  );

  @override
  Future<bool> ping() async {
    try {
      final response = await dioClient.dio.head(
        OfflineEndpoints.ping,
        options: Options(
          sendTimeout: pingTimeout,
          receiveTimeout: pingTimeout,
          validateStatus: (_) => true,
        ),
      ).timeout(pingTimeout + const Duration(seconds: 1));
      final status = response.statusCode ?? 0;
      return status >= 200 && status < 300;
    } catch (_) {
      return false;
    }
  }

  @override
  Future<ApiResult<OfflineManifest>> getManifest() {
    return _send((dio) => dio.get(OfflineEndpoints.manifest, options: _options), OfflineJson.manifest);
  }

  @override
  Future<ApiResult<SavedWikiCard>> getWikiCard(int cardId) {
    return _send(
      (dio) => dio.get(OfflineEndpoints.wiki(cardId), options: _options),
      (data) => OfflineJson.wikiPackage(data, savedAt: DateTime.now()),
    );
  }

  @override
  Future<ApiResult<SavedVocabulary>> getVocabulary() {
    return _send(
      (dio) => dio.get(OfflineEndpoints.vocabulary, options: _options),
      (data) => OfflineJson.vocabulary(data, savedAt: DateTime.now()),
    );
  }

  @override
  Future<ApiResult<PracticePack>> createPracticePack({List<int>? topicIds, int? size}) {
    return _send(
      (dio) => dio.post(
        OfflineEndpoints.practicePack,
        data: {
          if (topicIds != null && topicIds.isNotEmpty) 'topicIds': topicIds,
          'size': ?size,
        },
        options: _options,
      ),
      OfflineJson.pack,
    );
  }

  @override
  Future<ApiResult<List<SyncOperationResult>>> sync(List<PendingOperation> operations) {
    return _send(
      (dio) => dio.post(
        OfflineEndpoints.sync,
        data: {'operations': operations.map((o) => o.toRequest()).toList()},
        options: _options,
      ),
      OfflineJson.syncResults,
    );
  }

  Future<ApiResult<T>> _send<T>(
    Future<Response<dynamic>> Function(Dio dio) request,
    T Function(dynamic data) parse,
  ) async {
    try {
      final response = await request(dioClient.dio);
      return AdaptiveRemoteDataSource.decode<T>(response.statusCode ?? 500, response.data, parse);
    } on DioException catch (e) {
      final response = e.response;
      if (response != null && response.data is Map) {
        return AdaptiveRemoteDataSource.decode<T>(response.statusCode ?? 500, response.data, parse);
      }
      final error = e.error;
      if (error is AppException) return ApiFailure<T>.fromException(error);
      return ApiFailure<T>(
        message: 'Không thể kết nối đến máy chủ. Vui lòng kiểm tra lại kết nối mạng.',
        code: AdaptiveErrorCodes.network,
        statusCode: response?.statusCode,
      );
    } catch (_) {
      return ApiFailure<T>(message: 'Dữ liệu tải về không hợp lệ.', code: AdaptiveErrorCodes.parse);
    }
  }
}
