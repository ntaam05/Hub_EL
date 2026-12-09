import 'package:dio/dio.dart';
import '../../../../core/errors/app_exceptions.dart';
import '../../../../core/network/api_result.dart';
import '../../../../core/network/dio_client.dart';
import '../../domain/entities/adaptive_entities.dart';
import '../models/adaptive_json.dart';

abstract class AdaptiveEndpoints {
  static const String overview = '/api/v1/adaptive/overview';
  static const String topics = '/api/v1/adaptive/topics';
  static String topicHistory(int topicId) => '/api/v1/adaptive/topics/$topicId/history';
  static const String recommendations = '/api/v1/adaptive/recommendations';
  static const String insight = '/api/v1/adaptive/insight';
  static const String practice = '/api/v1/adaptive/practice';
  static const String practiceSubmit = '/api/v1/adaptive/practice/submit';
}

abstract class AdaptiveErrorCodes {
  static const String featureDisabled = 'FEATURE_DISABLED';
  static const String noTopics = 'NO_TOPICS';
  static const String noQuestions = 'NO_QUESTIONS';
  static const String tokenExpired = 'TOKEN_EXPIRED';
  static const String inProgress = 'IN_PROGRESS';
  static const String network = 'NETWORK_ERROR';
  static const String parse = 'PARSE_ERROR';
}

abstract class IAdaptiveRemoteDataSource {
  Future<ApiResult<AdaptiveOverview>> getOverview();

  Future<ApiResult<TopicPage>> getTopics({
    String? status,
    required String sort,
    required int page,
    required int limit,
  });

  Future<ApiResult<TopicHistory>> getTopicHistory(int topicId);

  Future<ApiResult<List<TopicRecommendation>>> getRecommendations();

  Future<ApiResult<LearningInsight?>> getInsight();

  Future<ApiResult<PracticeSet>> createPractice({List<int>? topicIds, int? size});

  Future<ApiResult<PracticeResult>> submitPractice({
    required String practiceToken,
    required List<PracticeAnswer> answers,
  });
}

class AdaptiveRemoteDataSource implements IAdaptiveRemoteDataSource {
  final DioClient dioClient;

  AdaptiveRemoteDataSource({required this.dioClient});

  static final Options _options = Options(
    validateStatus: (status) => status != null && status < 500 && status != 401 && status != 403,
  );

  @override
  Future<ApiResult<AdaptiveOverview>> getOverview() {
    return _send((dio) => dio.get(AdaptiveEndpoints.overview, options: _options), AdaptiveJson.overview);
  }

  @override
  Future<ApiResult<TopicPage>> getTopics({
    String? status,
    required String sort,
    required int page,
    required int limit,
  }) {
    return _send(
      (dio) => dio.get(
        AdaptiveEndpoints.topics,
        queryParameters: {
          'status': ?status,
          'sort': sort,
          'page': page,
          'limit': limit,
        },
        options: _options,
      ),
      AdaptiveJson.topicPage,
    );
  }

  @override
  Future<ApiResult<TopicHistory>> getTopicHistory(int topicId) {
    return _send(
      (dio) => dio.get(AdaptiveEndpoints.topicHistory(topicId), options: _options),
      AdaptiveJson.topicHistory,
    );
  }

  @override
  Future<ApiResult<List<TopicRecommendation>>> getRecommendations() {
    return _send(
      (dio) => dio.get(AdaptiveEndpoints.recommendations, options: _options),
      AdaptiveJson.recommendations,
    );
  }

  @override
  Future<ApiResult<LearningInsight?>> getInsight() {
    return _send((dio) => dio.get(AdaptiveEndpoints.insight, options: _options), AdaptiveJson.insight);
  }

  @override
  Future<ApiResult<PracticeSet>> createPractice({List<int>? topicIds, int? size}) {
    return _send(
      (dio) => dio.post(
        AdaptiveEndpoints.practice,
        data: {
          if (topicIds != null && topicIds.isNotEmpty) 'topicIds': topicIds,
          'size': ?size,
        },
        options: _options,
      ),
      AdaptiveJson.practiceSet,
    );
  }

  @override
  Future<ApiResult<PracticeResult>> submitPractice({
    required String practiceToken,
    required List<PracticeAnswer> answers,
  }) {
    return _send(
      (dio) => dio.post(
        AdaptiveEndpoints.practiceSubmit,
        data: {
          'practiceToken': practiceToken,
          'answers': answers.map((a) => a.toJson()).toList(),
        },
        options: _options,
      ),
      AdaptiveJson.practiceResult,
    );
  }

  Future<ApiResult<T>> _send<T>(
    Future<Response<dynamic>> Function(Dio dio) request,
    T Function(dynamic data) parse,
  ) async {
    try {
      final response = await request(dioClient.dio);
      return decode<T>(response.statusCode ?? 500, response.data, parse);
    } on DioException catch (e) {
      final response = e.response;
      if (response != null && response.data is Map) {
        return decode<T>(response.statusCode ?? 500, response.data, parse);
      }
      final error = e.error;
      if (error is AppException) {
        return ApiFailure<T>.fromException(error);
      }
      return ApiFailure<T>(
        message: 'Không thể kết nối đến máy chủ. Vui lòng kiểm tra lại kết nối mạng.',
        code: AdaptiveErrorCodes.network,
        statusCode: response?.statusCode,
      );
    } catch (_) {
      return ApiFailure<T>(
        message: 'Không đọc được dữ liệu phân tích. Vui lòng thử lại.',
        code: AdaptiveErrorCodes.parse,
      );
    }
  }

  static ApiResult<T> decode<T>(int statusCode, dynamic body, T Function(dynamic data) parse) {
    if (body is Map && body['success'] == true && statusCode >= 200 && statusCode < 300) {
      try {
        return ApiSuccess<T>(parse(body['data']));
      } catch (_) {
        return ApiFailure<T>(
          message: 'Không đọc được dữ liệu phân tích. Vui lòng thử lại.',
          code: AdaptiveErrorCodes.parse,
          statusCode: statusCode,
        );
      }
    }

    String? code;
    String? message;
    if (body is Map) {
      final error = body['error'];
      if (error is Map) {
        code = error['code']?.toString();
        message = error['message']?.toString();
      } else if (error != null) {
        message = error.toString();
      }
      code ??= body['code']?.toString();
      message ??= body['message']?.toString();
    }

    return ApiFailure<T>(
      message: (message == null || message.trim().isEmpty) ? _defaultMessage(statusCode) : message,
      code: code ?? 'HTTP_$statusCode',
      statusCode: statusCode,
    );
  }

  static String _defaultMessage(int statusCode) {
    if (statusCode == 401) return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
    if (statusCode == 404) return 'Không tìm thấy dữ liệu.';
    if (statusCode >= 500) return 'Máy chủ đang gặp sự cố. Vui lòng thử lại sau.';
    return 'Đã có lỗi xảy ra (HTTP $statusCode).';
  }
}
