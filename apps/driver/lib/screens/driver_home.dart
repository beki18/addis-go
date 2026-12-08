import 'dart:async';
import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import '../services/api.dart';
import '../services/live_events.dart';
import 'requests_screen.dart';
import 'ride_screen.dart';

/// Driver home: verification + subscription status, online toggle (real GPS),
/// then live requests to bid on.
class DriverHome extends StatefulWidget {
  const DriverHome({super.key});
  @override
  State<DriverHome> createState() => _DriverHomeState();
}

class _DriverHomeState extends State<DriverHome> {
  Map<String, dynamic>? _me;
  bool _busy = false;
  StreamSubscription? _sub;
  Timer? _posTimer;

  @override
  void initState() {
    super.initState();
    _load();
    _sub = LiveEvents.stream.listen((e) {
      if (e['type'] == 'request:new' || e['type'] == 'request:matched') _load();
    });
  }

  Future<void> _load() async {
    try {
      final r = await Api.get('/me');
      if (!mounted) return;
      setState(() => _me = r);
      if (_online) _startPositionLoop();
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  bool get _online => _me?['driver']?['online'] == 1;
  bool get _verified => _me?['driver']?['verified'] == 1;
  bool get _subActive => _me?['subscriptionActive'] == true;

  Future<void> _toggleOnline() async {
    setState(() => _busy = true);
    try {
      if (_online) {
        await Api.post('/driver/offline');
        _posTimer?.cancel();
      } else {
        final pos = await Geolocator.getCurrentPosition();
        await Api.post('/driver/online', {'lat': pos.latitude, 'lng': pos.longitude});
      }
      await _load();
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } finally { if (mounted) setState(() => _busy = false); }
  }

  /* while online: push real GPS position to the server every 8s
     (rides tracking + distance to pickup) */
  void _startPositionLoop() {
    _posTimer?.cancel();
    _posTimer = Timer.periodic(const Duration(seconds: 8), (_) async {
      try {
        final pos = await Geolocator.getCurrentPosition();
        await Api.post('/driver/location', {'lat': pos.latitude, 'lng': pos.longitude});
      } catch (_) {}
    });
  }

  Future<void> _checkWonRide() async {
    try {
      final r = await Api.get('/driver/won-ride');
      if (r['trip'] != null && mounted) {
        Navigator.push(context, MaterialPageRoute(builder: (_) => const RideScreen()));
      }
    } on ApiException catch (_) {}
  }

  @override
  void dispose() { _sub?.cancel(); _posTimer?.cancel(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    final user = _me?['user'];
    final driver = _me?['driver'];
    final sub = _me?['subscription'];

    return Scaffold(
      appBar: AppBar(
        title: const Text('Addis Go Driver'),
        actions: [
          IconButton(icon: const Icon(Icons.logout), onPressed: () async {
            await Api.post('/driver/offline');
            await Api.saveToken(null); LiveEvents.disconnect();
            if (!mounted) return;
            Navigator.pushNamedAndRemoveUntil(context, '/', (_) => false);
          }),
        ],
      ),
      body: _me == null
          ? const Center(child: CircularProgressIndicator())
          : ListView(padding: const EdgeInsets.all(16), children: [
        Card(child: ListTile(
          leading: CircleAvatar(child: Text('${user?['name'] ?? ''}'.split(' ')
              .map((w) => w.isNotEmpty ? w[0] : '').take(2).join())),
          title: Text('${user?['name']}'),
          subtitle: Text('★ ${user?['rating']} · ${driver?['car_model']} · ${driver?['plate']}'),
        )),
        const SizedBox(height: 10),
        Card(child: Padding(padding: const EdgeInsets.all(12),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(_verified ? 'Verified ✓' : 'Verification pending',
                style: TextStyle(fontWeight: FontWeight.bold,
                    color: _verified ? Colors.green : Colors.orange)),
            if (sub != null)
              Text('Subscription: ${sub['months']} mo · ${sub['amount_birr']} ETB · until ${sub['expires_at']}'.split('T').first,
                  style: const TextStyle(color: Colors.grey)),
          ]))),
        const SizedBox(height: 10),
        if (!_verified)
          const Text('Verification in review. You will get an SMS when approved.',
              style: TextStyle(color: Colors.orange)),
        if (_verified && !_subActive && sub == null)
          const Text('Choose a subscription to go online.',
              style: TextStyle(color: Colors.orange)),
        if (_verified && _subActive) ...[
          FilledButton.icon(
            icon: Icon(_online ? Icons.stop_circle : Icons.play_arrow),
            label: Text(_online ? 'Go offline' : 'Go online'),
            style: FilledButton.styleFrom(backgroundColor: _online ? Colors.red : Colors.green),
            onPressed: _busy ? null : _toggleOnline,
          ),
          const SizedBox(height: 10),
          if (_online) const RequestsScreen(),
        ],
      ]),
    );
  }
}
