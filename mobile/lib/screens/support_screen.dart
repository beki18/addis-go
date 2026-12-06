import 'package:flutter/material.dart';
import '../../services/api.dart';

/// Customer support tickets.
class SupportScreen extends StatefulWidget {
  const SupportScreen({super.key});
  @override
  State<SupportScreen> createState() => _SupportScreenState();
}

class _SupportScreenState extends State<SupportScreen> {
  List<dynamic> _tickets = [];
  final _body = TextEditingController();
  String _subject = 'Ride';
  bool _busy = false;

  @override
  void initState() { super.initState(); _load(); }

  Future<void> _load() async {
    try {
      final r = await Api.get('/tickets/mine');
      if (mounted) setState(() => _tickets = r['tickets']);
    } on ApiException catch (_) {}
  }

  Future<void> _send() async {
    if (_body.text.trim().isEmpty) return;
    setState(() => _busy = true);
    try {
      await Api.post('/tickets', {'subject': _subject, 'body': _body.text.trim()});
      _body.clear();
      await _load();
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
      }
    } finally { if (mounted) setState(() => _busy = false); }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Support')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        DropdownButtonFormField<String>(
          initialValue: _subject,
          decoration: const InputDecoration(labelText: 'Subject'),
          items: ['Ride', 'Payment', 'Driver', 'Account', 'Other']
              .map((s) => DropdownMenuItem(value: s, child: Text(s))).toList(),
          onChanged: (v) => _subject = v ?? 'Ride',
        ),
        const SizedBox(height: 12),
        TextField(controller: _body, maxLines: 4,
            decoration: const InputDecoration(
                labelText: 'What happened?', border: OutlineInputBorder())),
        const SizedBox(height: 12),
        FilledButton(onPressed: _busy ? null : _send,
            child: _busy ? const LinearProgressIndicator() : const Text('Send')),
        const SizedBox(height: 20),
        ..._tickets.map((t) => Card(child: ListTile(
          title: Text('${t['subject']}'),
          subtitle: Text('${t['body']}\n${t['reply'] != null ? 'Reply: ${t['reply']}' : 'Awaiting reply…'}'),
          isThreeLine: true,
          trailing: Text('${t['status']}'),
        ))),
      ]),
    );
  }
}
