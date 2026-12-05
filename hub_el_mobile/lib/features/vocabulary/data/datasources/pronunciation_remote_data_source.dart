import 'dart:typed_data';

import 'package:dio/dio.dart';
import '../../../../core/constants/api_endpoints.dart';
import '../../../../core/errors/app_exceptions.dart';
import '../../../../core/network/api_result.dart';
import '../../../../core/network/dio_client.dart';
import '../models/pronunciation_models.dart';

class ReferenceAudioBytesResult {
  final Uint8List bytes;
  final String contentType;

  const ReferenceAudioBytesResult({
    required this.bytes,
    required this.contentType,
  });
}

abstract class IPronunciationRemoteDataSource {
  Future<ApiResult<VocabularyPronunciationMetadataModel>> getMetadata({
    required int cardId,
    required String word,
    int? vocabId,
  });

  Future<ApiResult<NormalizedPronunciationAssessmentModel>> assessPronunciation({
    required int cardId,
    required String word,
    int? vocabId,
    required String accent,
    required String audioFilePath,
    required String idempotencyKey,
  });

  Future<ApiResult<ReferenceAudioBytesResult>> getReferenceAudio({
    required int cardId,
    required String word,
    int? vocabId,
    required String accent,
  });
}

class PronunciationRemoteDataSource implements IPronunciationRemoteDataSource {
  final DioClient dioClient;

  PronunciationRemoteDataSource({required this.dioClient});

  @override
  Future<ApiResult<VocabularyPronunciationMetadataModel>> getMetadata({
    required int cardId,
    required String word,
    int? vocabId,
  }) {
    final queryParameters = <String, dynamic>{
      'cardId': cardId,
      'word': word,
      if (vocabId != null && vocabId > 0) 'vocabId': vocabId,
    };

    return dioClient.get<VocabularyPronunciationMetadataModel>(
      ApiEndpoints.pronunciationMetadata,
      queryParameters: queryParameters,
      fromJson: (json) {
        if (json is Map<String, dynamic>) {
          return VocabularyPronunciationMetadataModel.fromJson(json);
        }
        throw Exception('Dữ liệu thông tin phát âm không đúng định dạng.');
      },
    );
  }

  @override
  Future<ApiResult<NormalizedPronunciationAssessmentModel>> assessPronunciation({
    required int cardId,
    required String word,
    int? vocabId,
    required String accent,
    required String audioFilePath,
    required String idempotencyKey,
  }) async {
    final audioPart = await MultipartFile.fromFile(
      audioFilePath,
      filename: 'recording.wav',
      contentType: DioMediaType('audio', 'wav'),
    );

    final fields = <String, dynamic>{
      'audio': audioPart,
      'cardId': cardId.toString(),
      'word': word,
      if (vocabId != null && vocabId > 0) 'vocabId': vocabId.toString(),
      'accent': accent,
      'idempotencyKey': idempotencyKey,
    };

    final formData = FormData.fromMap(fields);

    return dioClient.post<NormalizedPronunciationAssessmentModel>(
      ApiEndpoints.pronunciationAssess,
      data: formData,
      options: Options(
        contentType: 'multipart/form-data',
        headers: {
          'x-idempotency-key': idempotencyKey,
        },
      ),
      fromJson: (json) {
        if (json is Map<String, dynamic>) {
          return NormalizedPronunciationAssessmentModel.fromJson(json);
        }
        throw Exception('Dữ liệu kết quả đánh giá phát âm không đúng định dạng.');
      },
    );
  }

  @override
  Future<ApiResult<ReferenceAudioBytesResult>> getReferenceAudio({
    required int cardId,
    required String word,
    int? vocabId,
    required String accent,
  }) async {
    final queryParameters = <String, dynamic>{
      'cardId': cardId,
      'word': word,
      if (vocabId != null && vocabId > 0) 'vocabId': vocabId,
      'accent': accent,
    };

    try {
      final response = await dioClient.dio.get<List<int>>(
        ApiEndpoints.pronunciationReferenceAudio,
        queryParameters: queryParameters,
        options: Options(responseType: ResponseType.bytes),
      );

      final contentType = response.headers.value('content-type') ?? '';
      final rawBytes = response.data;
      if (response.statusCode == 200 &&
          contentType.toLowerCase().contains('audio/') &&
          rawBytes != null &&
          rawBytes.isNotEmpty) {
        return ApiSuccess(
          ReferenceAudioBytesResult(
            bytes: Uint8List.fromList(rawBytes),
            contentType: contentType,
          ),
        );
      }

      return const ApiFailure(
        message: 'Máy chủ không trả về âm thanh mẫu hợp lệ.',
        code: 'REFERENCE_AUDIO_UNAVAILABLE',
      );
    } on DioException catch (e) {
      if (e.error is AppException) {
        return ApiFailure.fromException(e.error as AppException);
      }
      return ApiFailure(
        message: e.message ?? 'Không thể tải âm thanh phát âm mẫu.',
        statusCode: e.response?.statusCode,
      );
    } catch (e) {
      return ApiFailure(
        message: 'Lỗi tải âm thanh mẫu: $e',
        code: 'REFERENCE_AUDIO_ERROR',
      );
    }
  }
}
