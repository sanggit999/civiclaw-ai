import 'dart:convert';

import 'package:civiclaw_app/data/models.dart';
import 'package:civiclaw_app/data/sse_parser.dart';
import 'package:civiclaw_app/logic/find_source.dart';
import 'package:flutter_test/flutter_test.dart';

import 'helpers.dart';

Source src(String reference, [String doc = '168/2024/NĐ-CP']) =>
    Source(id: reference, fullReference: reference, docNumber: doc, content: 'x');

Citation cite(String reference, {String article = 'Điều 1', String? clause, String doc = '168/2024/NĐ-CP'}) =>
    Citation(fullReference: reference, article: article, clause: clause, docNumber: doc);

void main() {
  test('parseSse ghép đúng khi chunk cắt giữa ký tự nhiều byte và giữa hai dòng', () async {
    final bytes = utf8.encode(sse('progress', {'message': 'Đang tra cứu ạ'}) + sse('done', {'a': 1}));
    final oneByOne = Stream.fromIterable(bytes.map((b) => [b]));

    final events = await parseSse(oneByOne).toList();

    expect(events.map((e) => e.event), ['progress', 'done']);
    expect(jsonDecode(events.first.data)['message'], 'Đang tra cứu ạ');
  });

  test('chatStream gửi khoá và sessionId, phát tiến trình rồi done, bỏ qua token', () async {
    late Map<String, String> headers;
    late String sent;
    final api = apiWith((request, body) async {
      headers = request.headers;
      sent = body;
      return ok(sse('progress', {'message': 'p'}) + sse('token', {'chunk': 't'}) + sse('done', done()));
    });

    final events = await api.chatStream(query: 'q', sessionId: 's-0').toList();

    expect(headers['x-api-key'], 'app-key');
    expect(jsonDecode(sent), {'query': 'q', 'sessionId': 's-0'});
    expect(events, hasLength(2));
    expect((events.first as ChatProgress).message, 'p');
    final result = events.last as ChatDone;
    expect(result.sessionId, 's-1');
    expect(result.sources.single.content, 'NGUYÊN VĂN ĐIỀU 7');
  });

  const doc = 'Nghị định 168/2024/NĐ-CP';

  test('findSources: khớp đúng điều khoản được trích', () {
    final sources = [src('Khoản 1 Điều 6 $doc'), src('Khoản 3 Điều 6 $doc')];

    final found = findSources(cite('Khoản 3 Điều 6 $doc', article: 'Điều 6', clause: 'Khoản 3'), sources);

    expect(found, [sources[1]]);
  });

  test('findSources: trích cấp Điều thì trả mọi đoạn thuộc Điều đó, không tự chọn một', () {
    final sources = [src('Điểm a Khoản 3 Điều 6 $doc'), src('Điểm đ Khoản 3 Điều 6 $doc'), src('Điều 7 $doc')];

    final found = findSources(cite('Khoản 3 Điều 6 Nghị định số 168', article: 'Điều 6', clause: 'Khoản 3'), sources);

    expect(found, [sources[0], sources[1]]);
  });

  test('findSources: chỉ có đoạn cấp cha thì trả đoạn cha', () {
    final sources = [src('Khoản 3 Điều 6 $doc')];

    final found = findSources(
        cite('Điểm đ Khoản 3 Điều 6 $doc', article: 'Điều 6', clause: 'Khoản 3'), sources);

    expect(found, sources);
  });

  test('findSources: không rõ văn bản mà khớp nhiều văn bản thì không đoán', () {
    final sources = [src('Điều 6 Luật 36/2024/QH15', '36/2024/QH15'), src('Điều 6 $doc')];

    expect(findSources(cite('Điều 6', article: 'Điều 6', doc: ''), sources), isEmpty);
  });

  test('findSources: "Điều 1" không khớp "Điều 12", sai văn bản thì rỗng', () {
    final sources = [src('Điều 12 $doc'), src('Điều 1 Luật 36/2024/QH15', '36/2024/QH15')];

    expect(findSources(cite('Điều 1 $doc'), sources), isEmpty);
  });
}
