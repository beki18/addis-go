import 'dart:async';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import '../../services/api.dart';
import '../../services/live_events.dart';
import 'driver_apply_wizard.dart';
import 'driver_bid_screen.dart';

/// Driver home: verification status, subscription, online toggle, live requests.
class DriverHome extends StatefulWidget {
  const DriverHome({super.key});
  @override
  State<DriverHome> createState() => _DriverHomeState();
}

class _DriverHomeState extends State<DriverHome> {
  Map<String, dynamic>? _me;
  bool _busy = false;
  StreamSubscription? _sub;

  @override
  void initState() {
    super.initState();
    _load();
    _sub = LiveEvents.stream.listen((e) {
      if (e['type'] == 'request:new' || e['type'] == 'bid:new') _load();
    });
  }

  Future<void> _load() async {
    try {
      final r = await Api.get('/me');
      if (!mounted) return;
      setState(() => _me = r);
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
      }
    }
  }

  Map<String, dynamic>? get _driver => _me?['driver'];
  bool get _verified => _driver?['verified'] == 1;
  bool get _subActive => _me?['subscriptionActive'] == true;
  bool get _online => _driver?['online'] == 1;

  Future<void> _toggleOnline() async {
    setState(() => _busy = true);
    try {
      if (_online) {
        await Api.post('/driver/offline');
      } else {
        // production: geolocator current position here
        await Api.post('/driver/online', {'lat': 9.01, 'lng': 38.80});
      }
      await _load();
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
      }
    } finally { if (mounted) setState(() => _busy = false); }
  }

  @override
  void dispose() { _sub?.cancel(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    final user = _me?['user'];
    final driver = _driver;
    final sub = _me?['subscription'];

    // not a driver yet → apply wizard
    if (_me != null && driver == null) {
      return const DriverApplyWizard();
    }

    return Scaffold(
      appBar: AppBar(
        title: const Text('Driver'),
        actions: [
          IconButton(icon: const Icon(Icons.logout), onPressed: () async {
            await Api.saveToken(null);
            LiveEvents.disconnect();
            if (!mounted) return;
            Navigator.pushNamedAndRemoveUntil(context, '/', (_) => false);
          }),
        ],
      ),
      body: _me == null
          ? const Center(child: CircularProgressIndicator())
          : ListView(padding: const EdgeInsets.all(16), children: [
        Card(child: ListTile(
          leading: CircleAvatar(child: Text('${user?['name'] ?? ''}'.split(' ').map((w) => w.isNotEmpty ? w[0] : '').take(2).join())),
          title: Text('${user?['name']}'),
          subtitle: Text('★ ${user?['rating']} · ${driver?['car_model']} · ${driver?['plate']}'),
        )),
        const SizedBox(height: 10),
        _statusCard(),
        const SizedBox(height: 10),
        if (_verified && _subActive) ...[
          FilledButton.icon(
            icon: Icon(_online ? Icons.circle : Icons.play_arrow),
            label: Text(_online ? 'Go offline' : 'Go online'),
            style: FilledButton.styleFrom(backgroundColor: _online ? Colors.red : Colors.green),
            onPressed: _busy ? null : _toggleOnline,
          ),
          const SizedBox(height: 10),
          if (_online) const DriverBidScreen(embedded: true),
        ],
        if (!_verified)
          const Text('Verification in review. You will get an SMS when approved.',
              style: TextStyle(color: Colors.orange)),
      ]),
    );
  }

  Widget _statusCard() {
    final sub = _me?['subscription'];
    String status = _verified ? 'Verified ✓' : 'Verification pending';
    return Card(child: Padding(
      padding: const EdgeInsets.all(12),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(status, style: const TextStyle(fontWeight: FontWeight.bold)),
        if (sub != null)
          Text('Subscription: ${sub['months']} month(s) · ${sub['amount_birr']} ETB · until ${sub['expires_at']}'.split('T').first,
              style: const TextStyle(color: Colors.grey)),
      ]),
    ));
  }
}
