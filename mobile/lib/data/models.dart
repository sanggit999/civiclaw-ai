typedef Json = Map<String, dynamic>;

List<T> _list<T>(Object? raw, T Function(Json) fromJson) =>
    ((raw as List?) ?? const []).map((item) => fromJson(item as Json)).toList();

class Citation {
  const Citation({
    required this.fullReference,
    this.article = '',
    this.clause,
    this.point,
    this.docNumber = '',
  });

  factory Citation.fromJson(Json json) => Citation(
        fullReference: json['fullReference'] as String,
        article: json['article'] as String? ?? '',
        clause: json['clause'] as String?,
        point: json['point'] as String?,
        docNumber: json['docNumber'] as String? ?? '',
      );

  final String fullReference;
  final String article;
  final String? clause;
  final String? point;
  final String docNumber;

  Json toJson() => {
        'fullReference': fullReference,
        'article': article,
        'clause': clause,
        'point': point,
        'docNumber': docNumber,
      };
}

/// Đoạn luật nguyên văn do server gửi kèm câu trả lời
class Source {
  const Source({
    required this.id,
    required this.fullReference,
    required this.docNumber,
    required this.content,
  });

  factory Source.fromJson(Json json) => Source(
        id: json['id'] as String,
        fullReference: json['fullReference'] as String,
        docNumber: json['docNumber'] as String? ?? '',
        content: json['content'] as String,
      );

  final String id;
  final String fullReference;
  final String docNumber;
  final String content;

  Json toJson() =>
      {'id': id, 'fullReference': fullReference, 'docNumber': docNumber, 'content': content};
}

class ChatMessage {
  const ChatMessage({
    required this.fromUser,
    required this.text,
    this.isGrounded = true,
    this.citations = const [],
    this.sources = const [],
    this.animate = false,
  });

  factory ChatMessage.fromJson(Json json) => ChatMessage(
        fromUser: json['fromUser'] as bool,
        text: json['text'] as String,
        isGrounded: json['isGrounded'] as bool? ?? true,
        citations: _list(json['citations'], Citation.fromJson),
        sources: _list(json['sources'], Source.fromJson),
      );

  final bool fromUser;
  final String text;
  final bool isGrounded;
  final List<Citation> citations;
  final List<Source> sources;
  /// Chỉ câu trả lời vừa nhận mới chạy hiệu ứng; không lưu xuống máy
  final bool animate;

  ChatMessage shown() => ChatMessage(
      fromUser: fromUser,
      text: text,
      isGrounded: isGrounded,
      citations: citations,
      sources: sources);

  Json toJson() => {
        'fromUser': fromUser,
        'text': text,
        'isGrounded': isGrounded,
        'citations': [for (final item in citations) item.toJson()],
        'sources': [for (final item in sources) item.toJson()],
      };
}

sealed class ChatEvent {
  const ChatEvent();
}

class ChatProgress extends ChatEvent {
  const ChatProgress(this.message);
  final String message;
}

class ChatDone extends ChatEvent {
  const ChatDone({
    required this.sessionId,
    required this.answer,
    required this.isGrounded,
    required this.citations,
    required this.sources,
  });

  factory ChatDone.fromJson(Json json) => ChatDone(
        sessionId: json['sessionId'] as String? ?? '',
        answer: json['answer'] as String,
        isGrounded: json['isGrounded'] as bool? ?? false,
        citations: _list(json['citations'], Citation.fromJson),
        sources: _list(json['verifiedSources'], Source.fromJson),
      );

  final String sessionId;
  final String answer;
  final bool isGrounded;
  final List<Citation> citations;
  final List<Source> sources;
}

enum FailureKind {
  network('Không kết nối được máy chủ.'),
  rateLimited('Bạn gửi quá nhanh, chờ một chút.'),
  unauthorized('Ứng dụng cấu hình sai khoá truy cập.'),
  tooLong('Câu hỏi quá dài.'),
  server('Hệ thống đang gặp sự cố.');

  const FailureKind(this.userMessage);
  final String userMessage;
}

class ApiFailure implements Exception {
  const ApiFailure(this.kind);

  factory ApiFailure.fromStatus(int status) => ApiFailure(switch (status) {
        400 => FailureKind.tooLong,
        401 || 403 => FailureKind.unauthorized,
        429 => FailureKind.rateLimited,
        _ => FailureKind.server,
      });

  final FailureKind kind;
  String get userMessage => kind.userMessage;
  /// Sai khoá thì gửi lại cũng vô ích
  bool get canRetry => kind != FailureKind.unauthorized && kind != FailureKind.tooLong;
}

typedef DomainItem = ({String code, String name});

/// Kết quả tra cứu; `hits` rỗng khi server báo không đủ khớp
class SearchOutcome {
  const SearchOutcome({required this.isFound, required this.hits});

  factory SearchOutcome.fromJson(Json json) {
    final isFound = json['isFound'] as bool? ?? false;
    return SearchOutcome(
      isFound: isFound,
      hits: isFound
          ? _list(json['results'], (item) => Source.fromJson(item['chunk'] as Json))
          : const [],
    );
  }

  final bool isFound;
  final List<Source> hits;
}
