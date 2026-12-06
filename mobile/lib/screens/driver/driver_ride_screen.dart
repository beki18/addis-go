import 'package:flutter/material.dart';
import '../../services/api.dart';

/// The won ride: pick-up details, agreed fare, PIN. Complete button.
class DriverRideScreen extends StatefulWidget {
  const DriverRideScreen({super.key});
  @override
  State<DriverRideScreen> createState() => _DriverRideScreenState();
}

class _DriverRideScreenState extends State<DriverRideScreen> {
  Map<String, dynamic>? _trip;
  bool _busy = false;

  @override
  void initState() { super.initState(); _load(); }

  Future<void> _load() async {
    try {
      final r = await Api.get('/driver/won-ride');
      if (mounted) setState(() => _trip = r['trip']);
    } on ApiException catch (_) {}
  }

  Future<void> _complete() async {
    setState(() => _busy = true);
    try {
      await Api.post('/driver/complete-trip');
      if (!mounted) return;
      Navigator.pop(context, true);
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
      }
    } finally { if (mounted) setState(() => _busy = false); }
  }

  @override
  Widget build(BuildContext context) {
    final t = _trip;
    return Scaffold(
      appBar: AppBar(title: const Text('Ride assigned')),
      body: t == null
          ? const Center(child: CircularProgressIndicator())
          : Padding(
        padding: const EdgeInsets.all(20),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Card(color: Colors.green.shade50, child: Padding(
            padding: const EdgeInsets.all(14),
            child: Text('${t['fare']} ETB won 🎉',
                style: const TextStyle(fontSize: 26, fontWeight: FontWeight.bold)),
          )),
          const SizedBox(height: 12),
          ListTile(leading: const Icon(Icons.location_on),
              title: Text('Pick up: ${t['from']}')),
          ListTile(leading: const Icon(Icons.flag),
              title: Text('Drop off: ${t['to']}')),
          ListTile(leading: const Icon(Icons.person),
              title: Text('Passenger: ${t['customer']} · ${t['payment_method']}')),
          Card(color: Colors.orange.shade50, child: Padding(
            padding: const EdgeInsets.all(14),
            child: Text('PIN: ${t['pin']}', style: const TextStyle(
                fontSize: 30, fontWeight: FontWeight.bold, letterSpacing: 8)),
          )),
          const Spacer(),
          FilledButton(onPressed: _busy ? null : _complete,
              child: _busy ? const LinearProgressIndicator()
                  : const Text('Complete ride · back online')),
        ]),
      ),
    );
  }
}
