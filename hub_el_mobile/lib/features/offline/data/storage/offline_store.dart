import 'dart:convert';
import 'dart:io';

typedef OfflineRootProvider = Future<Directory> Function();

class OfflineStore {
  static const int schemaVersion = 1;
  static const String folderName = 'hub_el_offline';

  final OfflineRootProvider rootProvider;
  final String userId;

  OfflineStore({required this.rootProvider, required this.userId});

  static String safeName(String value) {
    final cleaned = value.replaceAll(RegExp(r'[^A-Za-z0-9_-]'), '_');
    return cleaned.isEmpty ? '_' : cleaned;
  }

  Future<Directory> _base() async {
    final root = await rootProvider();
    return Directory('${root.path}${Platform.pathSeparator}$folderName');
  }

  Future<Directory> userDirectory() async {
    final base = await _base();
    return Directory('${base.path}${Platform.pathSeparator}${safeName(userId)}');
  }

  Future<File> _file(String relativePath) async {
    final dir = await userDirectory();
    final parts = relativePath.split('/').map(safeName).join(Platform.pathSeparator);
    return File('${dir.path}${Platform.pathSeparator}$parts.json');
  }

  Future<Map<String, dynamic>?> read(String relativePath) async {
    final file = await _file(relativePath);
    if (!await file.exists()) return null;
    try {
      final decoded = jsonDecode(await file.readAsString());
      if (decoded is! Map) return null;
      final envelope = Map<String, dynamic>.from(decoded);
      if (envelope['schema'] != schemaVersion || envelope['data'] is! Map) return null;
      return Map<String, dynamic>.from(envelope['data'] as Map);
    } catch (_) {
      return null;
    }
  }

  Future<void> write(String relativePath, Map<String, dynamic> data) async {
    final file = await _file(relativePath);
    await file.parent.create(recursive: true);
    final temp = File('${file.path}.tmp');
    await temp.writeAsString(jsonEncode({'schema': schemaVersion, 'data': data}), flush: true);
    await temp.rename(file.path);
  }

  Future<void> delete(String relativePath) async {
    final file = await _file(relativePath);
    if (await file.exists()) await file.delete();
  }

  Future<List<String>> list(String folder) async {
    final dir = await userDirectory();
    final target = Directory('${dir.path}${Platform.pathSeparator}${safeName(folder)}');
    if (!await target.exists()) return const [];
    final names = <String>[];
    await for (final entity in target.list()) {
      if (entity is File && entity.path.endsWith('.json')) {
        final name = entity.uri.pathSegments.last;
        names.add(name.substring(0, name.length - 5));
      }
    }
    names.sort();
    return names;
  }

  Future<int> sizeInBytes() async {
    final dir = await userDirectory();
    if (!await dir.exists()) return 0;
    var total = 0;
    await for (final entity in dir.list(recursive: true)) {
      if (entity is File) total += await entity.length();
    }
    return total;
  }

  Future<void> clear() async {
    final dir = await userDirectory();
    if (await dir.exists()) await dir.delete(recursive: true);
  }

  Future<void> removeOtherUsers() async {
    final base = await _base();
    if (!await base.exists()) return;
    final mine = safeName(userId);
    await for (final entity in base.list()) {
      if (entity is Directory && entity.uri.pathSegments.where((s) => s.isNotEmpty).last != mine) {
        await entity.delete(recursive: true);
      }
    }
  }

  Future<bool> hasContent() async {
    final dir = await userDirectory();
    if (!await dir.exists()) return false;
    await for (final entity in dir.list(recursive: true)) {
      if (entity is! File || !entity.path.endsWith('.json')) continue;
      final name = entity.uri.pathSegments.last;
      if (name != 'queue.json' && name != 'manifest.json') return true;
    }
    return false;
  }
}
