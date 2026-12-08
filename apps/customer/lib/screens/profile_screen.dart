import 'package:flutter/material.dart';
import '../../services/api.dart';
import 'home_screen.dart';

class ProfileScreen extends StatefulWidget {
  const ProfileScreen({super.key});
  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {
  final _name = TextEditingController();
  final _fayda = TextEditingController();
  bool _busy = false;

  Future<void> _submit() async {
    setState(() => _busy = true);
    try {
      await Api.post('/auth/complete-profile', {'name': _name.text, 'fayda': _fayda.text});
      if (!mounted) return;
      Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) => const HomeScreen()));
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } finally { if (mounted) setState(() => _busy = false); }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Your profile')),
      body: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          TextField(controller: _name, decoration: const InputDecoration(labelText: 'Full name')),
          const SizedBox(height: 12),
          TextField(controller: _fayda, keyboardType: TextInputType.number, maxLength: 12,
              decoration: const InputDecoration(
                  labelText: 'Fayda ID (optional)', helperText: '12 digits')),
          const SizedBox(height: 20),
          FilledButton(onPressed: _busy ? null : _submit,
              child: _busy ? const LinearProgressIndicator() : const Text('Continue')),
        ]),
      ),
    );
  }
}
