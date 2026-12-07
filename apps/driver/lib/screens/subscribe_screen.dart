import 'package:flutter/material.dart';
import '../services/api.dart';
import 'driver_home.dart';

/// Choose 1/3/6-month plan — drivers keep 100% of every fare.
class SubscribeScreen extends StatefulWidget {
  const SubscribeScreen({super.key});
  @override
  State<SubscribeScreen> createState() => _SubscribeScreenState();
}

class _SubscribeScreenState extends State<SubscribeScreen> {
  List<dynamic> _plans = [];
  int? _months;
  String _method = 'telebirr';
  bool _busy = false;

  @override
  void initState() { super.initState(); _load(); }

  Future<void> _load() async {
    final r = await Api.get('/plans');
    if (mounted) setState(() => _plans = r['plans']);
  }

  Future<void> _pay() async {
    if (_months == null) return;
    setState(() => _busy = true);
    try {
      // production: Telebirr/CBE Birr deep-link payment, transaction ref sent to server
      await Api.post('/driver/subscribe', {'months': _months, 'method': _method});
      if (!mounted) return;
      Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) => const DriverHome()));
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } finally { if (mounted) setState(() => _busy = false); }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Choose your plan')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        const Text('Pay a subscription, keep 100% of every fare. No commission.',
            style: TextStyle(fontSize: 16)),
        const SizedBox(height: 16),
        ..._plans.map((p) => Card(
          color: _months == p['months'] ? Colors.orange.shade50 : null,
          child: RadioListTile<int>(
            value: p['months'] as int,
            groupValue: _months,
            title: Text('${p['months']} month(s)'),
            subtitle: Text('${p['price_birr']} ETB'),
            onChanged: (v) => setState(() => _months = v),
          ),
        )),
        const SizedBox(height: 16),
        DropdownButtonFormField<String>(
          initialValue: _method,
          decoration: const InputDecoration(labelText: 'Payment method'),
          items: const [
            DropdownMenuItem(value: 'telebirr', child: Text('Telebirr')),
            DropdownMenuItem(value: 'cbe', child: Text('CBE Birr')),
            DropdownMenuItem(value: 'cash', child: Text('Cash at our office')),
          ],
          onChanged: (v) => setState(() => _method = v ?? 'telebirr'),
        ),
        const SizedBox(height: 20),
        FilledButton(onPressed: (_busy || _months == null) ? null : _pay,
            child: _busy ? const LinearProgressIndicator() : const Text('Pay & finish registration')),
      ]),
    );
  }
}
