import test from 'node:test'
import assert from 'node:assert/strict'
import type { User } from '../types/models.ts'
import { homePathFor } from './homePath.ts'

const user = (overrides: Partial<User> = {}): User => ({
  id: 'user-1',
  name: 'Test User',
  email: 'test@example.com',
  accountType: 'individual',
  role: 'individual',
  permissions: [],
  active: true,
  onboarded: true,
  language: 'en-IN',
  timezone: 'UTC',
  avatarColor: '#4f46e5',
  notificationPrefs: { push: true, email: true, sms: false, dailyDigest: true },
  createdAt: '',
  ...overrides,
})

test('authenticated onboarded accounts land on tasks, including business admins', () => {
  assert.equal(homePathFor(user()), '/app/tasks')
  assert.equal(homePathFor(user({ accountType: 'business', role: 'admin', permissions: ['task.view_all'] })), '/app/tasks')
})

test('signed-out and onboarding routes stay unchanged', () => {
  assert.equal(homePathFor(), '/login')
  assert.equal(homePathFor(user({ onboarded: false })), '/onboarding')
})
