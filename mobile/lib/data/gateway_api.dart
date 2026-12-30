import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

import '../config.dart';
import 'models.dart';
import 'sse_parser.dart';

/// Nơi duy nhất app nói chuyện với gateway; mọi lỗi ra ngoài đều là [ApiFailure]
class GatewayApi {
  GatewayApi({required this.client, required this.baseUrl, required this.appKey});

  final http.Client client;
  final String baseUrl;
  final String appKey;

  Map<String, String> get _headers => {
        'content-type': 'application/json; charset=utf-8',
        if (appKey.isNotEmpty) 'x-api-key': appKey,
      };

  Stream<ChatEvent> chatStream({required String query, required String sessionId}) async* {
    try {
      final request = http.Request('POST', Uri.parse('$baseUrl/api/v1/chat/stream'))
        ..headers.addAll(_headers)
        ..body = jsonEncode({'query': query, 'sessionId': sessionId});
      final response = await client.send(request).timeout(AppConfig.connectTimeout);
      if (response.statusCode != 200) throw ApiFailure.fromStatus(response.statusCode);

      // Hẹn giờ trên từng lần đọc; `stream.timeout()` làm việc đóng luồng bị treo trong widget test
      final events = StreamIterator(parseSse(response.stream));
      try {
        while (await events.moveNext().timeout(AppConfig.idleTimeout)) {
          final event = events.current;
          switch (event.event) {
            case 'progress':
              yield ChatProgress((jsonDecode(event.data) as Json)['message'] as String);
            case 'done':
              yield ChatDone.fromJson(jsonDecode(event.data) as Json);
              return;
            case 'error':
              throw const ApiFailure(FailureKind.server);
          }
        }
      } finally {
        unawaited(events.cancel());
      }
      // Luồng kết thúc mà chưa có done: coi như đứt kết nối
      throw const ApiFailure(FailureKind.network);
    } catch (error) {
      throw _toFailure(error);
    }
  }

  Future<SearchOutcome> search({required String query, String? domain}) => _data(
        () => client.post(Uri.parse('$baseUrl/api/v1/search'),
            headers: _headers,
            body: jsonEncode({'query': query, 'domain': ?domain})),
        SearchOutcome.fromJson,
      );

  Future<List<DomainItem>> domains() => _data(
        () => client.get(Uri.parse('$baseUrl/api/v1/domains'), headers: _headers),
        (data) => [
          for (final item in data['domains'] as List)
            (code: (item as Json)['code'] as String, name: item['name'] as String),
        ],
      );

  /// Gọi API JSON và bóc trường `data`
  Future<T> _data<T>(Future<http.Response> Function() send, T Function(Json) parse) async {
    try {
      final response = await send().timeout(AppConfig.connectTimeout);
      if (response.statusCode != 200) throw ApiFailure.fromStatus(response.statusCode);
      final body = jsonDecode(utf8.decode(response.bodyBytes)) as Json;
      return parse(body['data'] as Json);
    } catch (error) {
      throw _toFailure(error);
    }
  }

  ApiFailure _toFailure(Object error) => switch (error) {
        ApiFailure() => error,
        FormatException() || TypeError() => const ApiFailure(FailureKind.server),
        _ => const ApiFailure(FailureKind.network),
      };
}
