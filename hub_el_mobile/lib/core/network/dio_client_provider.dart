import 'package:flutter/widgets.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'dio_client.dart';

/// Lấy `DioClient` dùng chung từ `RepositoryProvider` ở root app (gắn sẵn `AuthInterceptor`).
/// Trả về instance fallback chỉ khi widget được render cô lập (ví dụ trong unit/widget test).
DioClient resolveDioClient(BuildContext context) {
  try {
    return context.read<DioClient>();
  } catch (_) {
    return DioClient();
  }
}
