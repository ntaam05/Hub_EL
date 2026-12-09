import 'package:flutter/widgets.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import '../../../core/network/dio_client.dart';
import '../../authentication/presentation/bloc/auth_bloc.dart';
import '../../authentication/presentation/bloc/auth_event.dart';
import '../domain/repositories/adaptive_repository.dart';
import 'datasources/adaptive_remote_data_source.dart';
import 'repositories/adaptive_repository_impl.dart';

abstract class AdaptiveDependencies {
  static DioClient? _fallbackClient;

  static IAdaptiveRepository repositoryOf(BuildContext context) {
    try {
      return context.read<IAdaptiveRepository>();
    } catch (_) {
      return AdaptiveRepositoryImpl(
        remoteDataSource: AdaptiveRemoteDataSource(dioClient: _dioClientOf(context)),
      );
    }
  }

  static DioClient _dioClientOf(BuildContext context) {
    try {
      return context.read<DioClient>();
    } catch (_) {
      return _fallbackClient ??= _createFallback(context);
    }
  }

  static DioClient _createFallback(BuildContext context) {
    AuthBloc? authBloc;
    try {
      authBloc = context.read<AuthBloc>();
    } catch (_) {
      authBloc = null;
    }
    return DioClient(
      onSessionExpired: () => authBloc?.add(const AuthSessionExpiredReceived()),
      onUserBanned: (reason) => authBloc?.add(AuthUserBannedReceived(reason: reason)),
    );
  }
}
