import 'dart:io';
import 'package:flutter/widgets.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:path_provider/path_provider.dart';
import '../../../core/storage/token_storage_service.dart';
import '../../adaptive/data/adaptive_dependencies.dart';
import '../../authentication/presentation/bloc/auth_bloc.dart';
import '../../authentication/presentation/bloc/auth_state.dart';
import 'datasources/offline_remote_data_source.dart';
import 'repositories/offline_repository.dart';
import 'storage/offline_store.dart';

abstract class OfflineDependencies {
  static Future<Directory> defaultRoot() => getApplicationSupportDirectory();

  static Future<String?> savedUserId({ITokenStorageService? tokenStorage}) async {
    try {
      final storage = tokenStorage ?? TokenStorageService();
      final token = await storage.getAccessToken();
      final refresh = await storage.getRefreshToken();
      if ((token == null || token.isEmpty) && (refresh == null || refresh.isEmpty)) return null;
      final id = await storage.getUserId();
      return (id == null || id.isEmpty) ? null : id;
    } catch (_) {
      return null;
    }
  }

  static String? signedInUserId(BuildContext context) {
    try {
      final state = context.read<AuthBloc>().state;
      if (state is Authenticated) return state.user.id;
    } catch (_) {
      return null;
    }
    return null;
  }

  static Future<OfflineRepository?> open(BuildContext context, {String? userId}) async {
    try {
      return context.read<OfflineRepository>();
    } catch (_) {}

    final client = AdaptiveDependencies.dioClientOf(context);
    final id = userId ?? signedInUserId(context) ?? await savedUserId();
    if (id == null) return null;
    final repository = OfflineRepository(
      store: OfflineStore(rootProvider: defaultRoot, userId: id),
      remote: OfflineRemoteDataSource(dioClient: client),
    );
    try {
      await repository.prepare();
    } catch (_) {}
    return repository;
  }

  static Future<bool> hasSavedContent(String userId) async {
    try {
      return await OfflineStore(rootProvider: defaultRoot, userId: userId).hasContent();
    } catch (_) {
      return false;
    }
  }
}
