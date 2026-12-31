import '../data/models.dart';

String _normalize(String text) => text.toLowerCase().replaceAll(RegExp(r'\s+'), ' ').trim();

/// true nếu [part] xuất hiện nguyên cụm, để "Điều 1" không khớp "Điều 12"
bool _contains(String text, String part) =>
    part.isNotEmpty &&
    RegExp('(^|[^\\p{L}\\p{N}])${RegExp.escape(part)}(\$|[^\\p{L}\\p{N}])', unicode: true)
        .hasMatch(text);

/// Các đoạn nguyên văn thuộc đúng điều khoản được trích.
///
/// Trả mọi đoạn khớp thay vì tự chọn một; không chắc thuộc văn bản nào thì trả rỗng,
/// vì hiện sai điều luật tệ hơn không hiện.
List<Source> findSources(Citation citation, List<Source> sources) {
  final wanted = _normalize(citation.fullReference);
  final exact = sources.where((s) => _normalize(s.fullReference) == wanted).toList();
  if (exact.isNotEmpty) return exact;

  final doc = _normalize(citation.docNumber);
  final parts = [citation.article, citation.clause, citation.point]
      .whereType<String>()
      .map(_normalize)
      .where((part) => part.isNotEmpty)
      .toList();

  // Đoạn con hoặc chính điều khoản được trích
  var found = <Source>[];
  if (citation.article.isNotEmpty) {
    found = sources.where((source) {
      final reference = _normalize(source.fullReference);
      final sameDoc = doc.isEmpty || _normalize(source.docNumber) == doc || _contains(reference, doc);
      return sameDoc && parts.every((part) => _contains(reference, part));
    }).toList();
  }
  // Không có thì lấy đoạn cấp cha nằm trọn trong trích dẫn
  if (found.isEmpty) {
    found = sources.where((s) => _contains(wanted, _normalize(s.fullReference))).toList();
  }
  return found.map((source) => source.docNumber).toSet().length == 1 ? found : const [];
}
