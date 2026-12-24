import { bindSessionStore } from './session-ledger.mjs'
import { ensureWritable, ensureChangesAllowed } from './privacy-controls.mjs'
import { cert, getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { FieldValue, getFirestore } from 'firebase-admin/firestore'
import { previewPhotos } from './cloudinary.mjs'
import { rankDailySeven } from './discovery.mjs'

// Three equal ASCII slices keep even a base64-encoded 2 MiB JPEG under
// Firestore's 1 MiB per document. Reuse the collection group for TTL.
function photoParts(ref) {
  return [0, 1, 2].map(index => ref.collection('identityVerificationRequests').doc(String(index)))
}

function removeParts(transaction, ref, data) {
  if (data?.photoKey) {
    for (const part of photoParts(ref)) transaction.delete(part)
  }
}

function timestampMillis(value) {
  if (value instanceof Date) return value.valueOf()
  if (typeof value?.toMillis === 'function') return value.toMillis()
  return Number.isSafeInteger(value) ? value : null
}

function getAdminApp() {
  const existing = getApps().find(app => app.name === 'kinda-backend')
  if (existing) return existing

  const projectId = process.env.FIREBASE_PROJECT_ID
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n')
  if (!projectId || !clientEmail || !privateKey) {
    throw new Error('Firebase Admin credentials are not configured.')
  }

  return initializeApp({
    credential: cert({ projectId, clientEmail, privateKey }),
    projectId,
  }, 'kinda-backend')
}

export function getFirebaseAccountService() {
  const app = getAdminApp()
  const db = getFirestore(app)
  const auth = getAuth(app)
  bindSessionStore(auth, db)
  return { auth, db, store: createAccountStore(db) }
}

export function createAccountStore(db, photoProvider = previewPhotos) {
  // An interrupted commit may have succeeded remotely. Check the current
  // reference before discarding any newly uploaded preview image.
  async function discardUnused(photos, profile, id) {
    if (!photos) return
    try {
      if ((await profile.get()).data()?.photoId !== id) await photos.remove(id)
    } catch {
      console.warn('Preview photo reconciliation required.')
    }
  }

  const profileRef = (uid, photos) =>
    db.collection(photos ? 'previewPhotoDrafts' : 'profiles').doc(uid)
  const setupRef = uid => db.collection('accountSetup').doc(uid)
  const rateRef = uid => db.collection('backendRateLimits').doc(uid)
  const verificationChallengeRef = uid => db.collection('identityVerificationChallenges').doc(uid)
  const verificationRequestRef = uid => db.collection('identityVerificationRequests').doc(uid)
  const pairId = (a, b) => [a, b].sort().join('_')
  const interactionRef = (fromUid, toUid) => db.collection('interactions').doc(`${fromUid}_${toUid}`)
  const matchRef = (a, b) => db.collection('matches').doc(pairId(a, b))
  const store = {
    async sendMessage(uid, matchId, text, now) {
      const threadRef = db.collection('matches').doc(matchId)
      const messageRef = threadRef.collection('messages').doc()

      return db.runTransaction(async transaction => {
        await ensureChangesAllowed(transaction, db, uid, now)
        const matchSnap = await transaction.get(threadRef)
        if (!matchSnap.exists) return { status: 'not_found' }

        const match = matchSnap.data()
        if (!Array.isArray(match.participants) || !match.participants.includes(uid)) {
          return { status: 'forbidden' }
        }
        if (match.status !== 'active') {
          return { status: 'unavailable' }
        }

        const peerUid = match.participants.find(id => id !== uid)
        const [blockOut, blockIn] = await Promise.all([
          transaction.get(db.collection('blocks').doc(`${uid}_${peerUid}`)),
          transaction.get(db.collection('blocks').doc(`${peerUid}_${uid}`)),
        ])
        if (blockOut.exists || blockIn.exists) {
          return { status: 'blocked' }
        }

        const message = {
          senderUid: uid,
          text,
          createdAt: now,
        }
        transaction.set(messageRef, message)
        transaction.update(threadRef, {
          updatedAt: now,
          lastMessageAt: now,
        })

        return {
          status: 'sent',
          message: { id: messageRef.id, ...message },
        }
      })
    },

    async listMessages(uid, matchId, limitCount = 50) {
      const threadRef = db.collection('matches').doc(matchId)
      const matchSnap = await threadRef.get()
      if (!matchSnap.exists) return { status: 'not_found' }

      const match = matchSnap.data()
      if (!Array.isArray(match.participants) || !match.participants.includes(uid)) {
        return { status: 'forbidden' }
      }
      if (match.status !== 'active') {
        return { status: 'unavailable' }
      }

      const peerUid = match.participants.find(id => id !== uid)
      const [blockOut, blockIn, messagesSnap] = await Promise.all([
        db.collection('blocks').doc(`${uid}_${peerUid}`).get(),
        db.collection('blocks').doc(`${peerUid}_${uid}`).get(),
        threadRef.collection('messages').orderBy('createdAt', 'asc').limit(limitCount).get(),
      ])
      if (blockOut.exists || blockIn.exists) {
        return { status: 'blocked' }
      }

      return {
        status: 'ok',
        messages: messagesSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })),
      }
    },
    async blockUser(uid, targetUid, now) {
      const blockRef = db.collection('blocks').doc(`${uid}_${targetUid}`)
      const pairMatchRef = matchRef(uid, targetUid)

      return db.runTransaction(async transaction => {
        await ensureChangesAllowed(transaction, db, uid, now)
        const existingMatch = await transaction.get(pairMatchRef)

        transaction.set(blockRef, {
          blockerUid: uid,
          blockedUid: targetUid,
          createdAt: now,
        })

        if (existingMatch.exists && existingMatch.data().status === 'active') {
          transaction.update(pairMatchRef, {
            status: 'blocked',
            blockedBy: uid,
            updatedAt: now,
          })
        }

        return { status: 'blocked' }
      })
    },

    async reportUser(uid, targetUid, reason, details, matchId, now) {
      const reportRef = db.collection('reports').doc()

      return db.runTransaction(async transaction => {
        await ensureChangesAllowed(transaction, db, uid, now)
        transaction.set(reportRef, {
          reporterUid: uid,
          reportedUid: targetUid,
          reason,
          details: details || '',
          matchId: matchId || null,
          status: 'open',
          createdAt: now,
        })

        return {
          status: 'submitted',
          reportId: reportRef.id,
        }
      })
    },
    async updateConversation(uid, matchId, action, now) {
      const threadRef = db.collection('matches').doc(matchId)

      return db.runTransaction(async transaction => {
        await ensureChangesAllowed(transaction, db, uid, now)
        const matchSnap = await transaction.get(threadRef)
        if (!matchSnap.exists) return { status: 'not_found' }

        const match = matchSnap.data()
        if (!Array.isArray(match.participants) || !match.participants.includes(uid)) {
          return { status: 'forbidden' }
        }
        if (match.status === 'blocked') {
          return { status: 'blocked' }
        }

        if (action === 'unmatch') {
          if (match.status !== 'active') return { status: 'unavailable' }
          transaction.update(threadRef, {
            status: 'unmatched',
            unmatchedBy: uid,
            updatedAt: now,
          })
          return { status: 'unmatched' }
        }

        const fieldMap = {
          mute: { path: `mutedBy.${uid}`, value: true },
          unmute: { path: `mutedBy.${uid}`, value: false },
          archive: { path: `archivedBy.${uid}`, value: true },
          unarchive: { path: `archivedBy.${uid}`, value: false },
        }
        const update = fieldMap[action]
        if (!update) return { status: 'invalid_action' }

        transaction.update(threadRef, {
          [update.path]: update.value,
          updatedAt: now,
        })

        return { status: 'updated', action }
      })
    },

    async listReports(status = 'open', limitCount = 25) {
      const snapshot = await db.collection('reports')
        .where('status', '==', status)
        .orderBy('createdAt', 'desc')
        .limit(limitCount)
        .get()

      return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }))
    },

    async resolveReport(reportId, reviewerUid, resolution, notes, now) {
      const reportRef = db.collection('reports').doc(reportId)

      return db.runTransaction(async transaction => {
        const snapshot = await transaction.get(reportRef)
        if (!snapshot.exists) return { status: 'not_found' }

        const current = snapshot.data()
        if (current.status !== 'open') return { status: 'already_resolved' }

        transaction.update(reportRef, {
          status: resolution,
          reviewedBy: reviewerUid,
          reviewNotes: notes || '',
          resolvedAt: now,
        })

        return { status: 'resolved', resolution, resolvedAt: now }
      })
    },
    async auditReview(actor, action, subject, at) {
      await db.collection('reviewAudit').add({
        actor, action, subject, at, expiresAt: new Date(at + 90 * 86400000),
      })
    },
    async getProfile(uid) {
      const photos = photoProvider(uid)
      const snapshot = await profileRef(uid, photos).get()
      if (!snapshot.exists) return null
      const draft = snapshot.data()
      let profile = draft
      if (photos) {
        const { photoId, ...fields } = draft
        profile = { ...fields, photo: await photos.read(photoId) }
      }
      return { ...profile, birthDate: profile.birthDate ?? (await setupRef(uid).get()).data()?.birthDate }
    },

    async getProfileName(uid) {
      const [snapshot] = await db.getAll(profileRef(uid, photoProvider(uid)), {
        fieldMask: ['displayName', 'lastName'],
      })
      return snapshot.exists ? snapshot.data() : null
    },

    async getDailySeven(uid, now) {
      const [profile, evidence, candidates, seenSnapshot, blocksOut, blocksIn] = await Promise.all([
        store.getProfile(uid),
        db.collection('verifiedEligibility').doc(uid).get(),
        db.collection('discoverableProfiles').where('optedIn', '==', true).limit(100).get(),
        db.collection('interactions').where('fromUid', '==', uid).select('toUid').get(),
        db.collection('blocks').where('blockerUid', '==', uid).select('blockedUid').get(),
        db.collection('blocks').where('blockedUid', '==', uid).select('blockerUid').get(),
      ])
      if (!profile || !evidence.exists) return []

      const excludedUids = new Set([
        ...seenSnapshot.docs.map(doc => doc.data().toUid),
        ...blocksOut.docs.map(doc => doc.data().blockedUid),
        ...blocksIn.docs.map(doc => doc.data().blockerUid),
      ])

      const eligibleCandidates = await Promise.all(candidates.docs
        .filter(candidate =>
          candidate.id !== uid &&
          !excludedUids.has(candidate.id) &&
          candidate.data().moderationStatus === 'approved',
        )
        .map(async candidate => {
          const data = candidate.data()
          const candidateEvidence = await db.collection('verifiedEligibility').doc(candidate.id).get()
          return {
            uid: candidate.id,
            optedIn: data.optedIn,
            moderationStatus: data.moderationStatus,
            profile: data.profile,
            evidence: candidateEvidence.exists ? candidateEvidence.data() : null,
          }
        }))
      return rankDailySeven({
        uid,
        profile,
        evidence: evidence.data(),
      }, eligibleCandidates, now, excludedUids)
    },

    async recordInteraction(uid, targetUid, action, now) {
      const outRef = interactionRef(uid, targetUid)
      const inRef = interactionRef(targetUid, uid)
      const pairMatchRef = matchRef(uid, targetUid)
      const blockOutRef = db.collection('blocks').doc(`${uid}_${targetUid}`)
      const blockInRef = db.collection('blocks').doc(`${targetUid}_${uid}`)

      return db.runTransaction(async transaction => {
        await ensureChangesAllowed(transaction, db, uid, now)
        const [targetDoc, existingOut, existingIn, blockOut, blockIn, existingMatch] = await Promise.all([
          transaction.get(db.collection('discoverableProfiles').doc(targetUid)),
          transaction.get(outRef),
          transaction.get(inRef),
          transaction.get(blockOutRef),
          transaction.get(blockInRef),
          transaction.get(pairMatchRef),
        ])

        if (!targetDoc.exists || targetDoc.data().optedIn !== true ||
            targetDoc.data().moderationStatus !== 'approved') {
          return { status: 'not_found' }
        }
        if (blockOut.exists || blockIn.exists) {
          return { status: 'blocked' }
        }
        if (existingOut.exists) {
          return {
            status: 'already_recorded',
            matched: existingMatch.exists && existingMatch.data().status === 'active',
            matchId: existingMatch.exists ? existingMatch.id : null,
          }
        }

        transaction.set(outRef, {
          fromUid: uid,
          toUid: targetUid,
          action,
          createdAt: now,
        })

        const isMutual = action === 'like' && existingIn.exists && existingIn.data().action === 'like'
        if (isMutual) {
          transaction.set(pairMatchRef, {
            participants: [uid, targetUid].sort(),
            status: 'active',
            createdAt: now,
            updatedAt: now,
          })
        }

        return {
          status: 'recorded',
          matched: isMutual,
          matchId: isMutual ? pairMatchRef.id : null,
        }
      })
    },

    async listMatches(uid) {
      const snapshot = await db.collection('matches')
        .where('participants', 'array-contains', uid)
        .where('status', '==', 'active')
        .orderBy('updatedAt', 'desc')
        .limit(50)
        .get()

      return Promise.all(snapshot.docs.map(async doc => {
        const data = doc.data()
        const peerUid = data.participants.find(id => id !== uid)
        const peerProfileSnap = await db.collection('discoverableProfiles').doc(peerUid).get()
        const peerProfile = peerProfileSnap.exists ? peerProfileSnap.data().profile : null
        return {
          matchId: doc.id,
          peerUid,
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
          profile: peerProfile ? {
            displayName: peerProfile.displayName,
            bio: peerProfile.bio,
            interests: peerProfile.interests,
            photo: peerProfile.photo,
          } : null,
        }
      }))
    },


    async createVerificationChallenge(uid, challenge, now) {
      await store.purgeExpiredVerificationRequests(now)
      const request = verificationRequestRef(uid)
      const challengeDocument = verificationChallengeRef(uid)
      return db.runTransaction(async transaction => {
        await ensureChangesAllowed(transaction, db, uid, now)
        const existing = await transaction.get(request)
        const current = existing.data()
        if (current?.status === 'approved' ||
            (current?.status === 'pending' && timestampMillis(current.expiresAt) > now)) return false
        removeParts(transaction, request, current)
        if (existing.exists) transaction.delete(request)
        transaction.set(challengeDocument, {
          ...challenge,
          expiresAt: new Date(challenge.expiresAt),
        })
        return true
      })
    },

    async createVerificationRequest(uid, input, now) {
      const challengeDocument = verificationChallengeRef(uid)
      const request = verificationRequestRef(uid)
      return db.runTransaction(async transaction => {
        await ensureChangesAllowed(transaction, db, uid, now)
        const [challengeSnapshot, existing] = await Promise.all([
          transaction.get(challengeDocument),
          transaction.get(request),
        ])
        const challenge = challengeSnapshot.data()
        const current = existing.data()
        if (!challengeSnapshot.exists || challenge.challengeId !== input.challengeId ||
            timestampMillis(challenge.expiresAt) <= now ||
            !Number.isSafeInteger(input.expiresAt) || input.expiresAt <= now ||
            current?.status === 'approved' ||
            (current?.status === 'pending' && timestampMillis(current.expiresAt) > now)) return false
        const profile = profileRef(uid, photoProvider(uid))
        const identity = (await transaction.get(profile)).data()
        if (!identity?.displayName || !identity.lastName) return false
        transaction.update(profile, { photoVerified: false })
        const split = input.photo.length > 900_000
        if (split) {
          const width = Math.ceil(input.photo.length / 3)
          for (const [index, ref] of photoParts(request).entries()) {
            transaction.set(ref, {
              photoKey: input.challengeId,
              segment: input.photo.slice(index * width, (index + 1) * width),
              expiresAt: new Date(input.expiresAt),
            })
          }
        } else {
          removeParts(transaction, request, current)
        }
        transaction.set(request, {
          uid,
          email: input.email,
          displayName: identity.displayName + ' ' + identity.lastName,
          code: challenge.code,
          ...(split ? { photoKey: input.challengeId } : { photo: input.photo }),
          status: 'pending',
          submittedAt: now,
          expiresAt: new Date(input.expiresAt),
        })
        transaction.delete(challengeDocument)
        return true
      })
    },

    async getVerificationStatus(uid, now) {
      return db.runTransaction(async transaction => {
        const [snapshot] = await transaction.getAll(verificationRequestRef(uid), {
          fieldMask: ['status', 'submittedAt', 'reviewedAt', 'expiresAt', 'photoKey'],
        })
        if (!snapshot.exists) return null
        const value = snapshot.data()
        if (value.status === 'pending' && timestampMillis(value.expiresAt) <= now) {
          removeParts(transaction, snapshot.ref, value)
          transaction.delete(snapshot.ref)
          return null
        }
        return {
          status: value.status,
          submittedAt: value.submittedAt,
          reviewedAt: value.reviewedAt,
        }
      })
    },

    async purgeExpiredVerificationRequests(now) {
      // A new submission reuses the same document path. Read and delete atomically.
      const expired = db.collection('identityVerificationRequests')
        .select('status', 'expiresAt', 'photoKey')
        .where('expiresAt', '<=', new Date(now))
        .limit(3) // Include deleted photo bytes in the 10 MiB transaction budget.
      await db.runTransaction(async transaction => {
        const result = await transaction.get(expired)
        for (const document of result.docs) {
          const data = document.data()
          if (data.status !== 'pending') continue
          removeParts(transaction, document.ref, data)
          transaction.delete(document.ref)
        }
      })
    },

    async listPendingVerificationRequests(now) {
      await store.purgeExpiredVerificationRequests(now)
      const snapshot = await db.collection('identityVerificationRequests')
        .select('email', 'displayName', 'code', 'status', 'submittedAt', 'expiresAt')
        .where('expiresAt', '>', new Date(now))
        .limit(10)
        .get()
      return snapshot.docs
        .map(document => ({ uid: document.id, ...document.data() }))
        .filter(request => request.status === 'pending')
        .map(({ uid, email, displayName, code, submittedAt }) => ({
          uid,
          email,
          displayName,
          code,
          submittedAt,
        }))
    },

    async getPendingVerificationPhoto(uid, now) {
      const ref = verificationRequestRef(uid)
      return db.runTransaction(async transaction => {
        const request = (await transaction.get(ref)).data()
        if (request?.status !== 'pending' || timestampMillis(request.expiresAt) <= now) return null
        if (!request.photoKey) return request.photo
        const parts = await transaction.getAll(...photoParts(ref))
        const segments = []
        for (const snapshot of parts) {
          const part = snapshot.data()
          if (part?.photoKey !== request.photoKey || typeof part.segment !== 'string' ||
              !part.segment || timestampMillis(part.expiresAt) <= now) return null
          segments.push(part.segment)
        }
        return segments.length === 3 ? segments.join('') : null
      })
    },

    async decideVerificationRequest(uid, reviewerUid, decision, now) {
      const request = verificationRequestRef(uid)
      return db.runTransaction(async transaction => {
        await ensureWritable(transaction, db, uid)
        const snapshot = await transaction.get(request)
        const current = snapshot.data()
        if (!snapshot.exists || current.status !== 'pending' ||
            timestampMillis(current.expiresAt) <= now) return null
        const profile = profileRef(uid, photoProvider(uid))
        const identity = (await transaction.get(profile)).data()
        if (decision === 'approved' && (!identity?.lastName ||
            current.displayName !== identity.displayName + ' ' + identity.lastName)) return null
        if (identity) transaction.update(profile, { photoVerified: decision === 'approved' })
        removeParts(transaction, request, current)
        transaction.update(request, {
          status: decision,
          reviewedAt: now,
          reviewedBy: reviewerUid,
          email: FieldValue.delete(),
          displayName: FieldValue.delete(),
          photo: FieldValue.delete(),
          photoKey: FieldValue.delete(),
          code: FieldValue.delete(),
          expiresAt: FieldValue.delete(),
        })
        return { reviewedAt: now }
      })
    },

    async consumeRateLimit(uid, now, limit, windowMs) {
      const ref = rateRef(uid)
      return db.runTransaction(async transaction => {
        const snapshot = await transaction.get(ref)
        const current = snapshot.data()
        if (current && (!Number.isSafeInteger(current.windowStartedAt) ||
            !Number.isSafeInteger(current.count) || current.count < 1)) {
          throw new Error('Invalid rate limit record.')
        }
        const freshWindow = !current || now - current.windowStartedAt >= windowMs ||
          now < current.windowStartedAt
        const count = freshWindow ? 1 : current.count + 1
        if (count > limit) return false
        transaction.set(ref, {
          windowStartedAt: freshWindow ? now : current.windowStartedAt,
          count,
          expiresAt: new Date(now + windowMs * 2),
        })
        return true
      })
    },

    async createProfile(uid, value, birthDate, now) {
      const photos = photoProvider(uid)
      const profile = profileRef(uid, photos)
      const setup = setupRef(uid)
      const photoId = photos ? await photos.upload(value.photo) : undefined
      const { photo, ...fields } = value
      const stored = photos ? { ...fields, photoId } : value

      let result
      try {
        result = await db.runTransaction(async transaction => {
          await ensureChangesAllowed(transaction, db, uid, now)
          const [existing, existingSetup] = await Promise.all([
            transaction.get(profile),
            transaction.get(setup),
          ])
          if (existingSetup.exists || existing.data()?.birthDate != null) return null
          const document = {
            ...stored,
            birthDate,
            photoVerified: false,
            status: 'private',
            updatedAt: now,
            createdAt: existing.data()?.createdAt ?? now,
          }
          transaction.set(profile, document)
          return {
            document,
            previous: existing.data()?.photoId,
          }
        })
      } catch (error) {
        await discardUnused(photos, profile, photoId)
        throw error
      }

      if (!result) {
        if (photos) await photos.remove(photoId).catch(() => console.warn('Preview photo cleanup required.'))
        return null
      }
      if (photos && result.previous && result.previous !== photoId) {
        await photos.remove(result.previous).catch(() => console.warn('Preview photo cleanup required.'))
      }
      return {
        ...value,
        birthDate,
        photoVerified: false,
        status: result.document.status,
        updatedAt: result.document.updatedAt,
      }
    },

    async saveProfile(uid, value, now) {
      const photos = photoProvider(uid)
      const profile = profileRef(uid, photos)
      const setup = setupRef(uid)
      const { photo, ...fields } = value
      const stored = photos ? { ...fields, photoId: await photos.upload(photo) } : value
      const { document, previous, birthDate, nameLocked } = await db.runTransaction(async transaction => {
        await ensureChangesAllowed(transaction, db, uid, now)
        const current = (await transaction.get(profile)).data()
        if (!current) return { document: null }
        const birthDate = current.birthDate ?? (await transaction.get(setup)).data()?.birthDate
        if (!Number.isSafeInteger(birthDate)) return { document: null }
        const review = (await transaction.get(verificationRequestRef(uid))).data()
        const locked = review?.status === 'approved' ||
          (review?.status === 'pending' && timestampMillis(review.expiresAt) > now)
        if (locked && (current.displayName !== value.displayName ||
            (current.lastName && current.lastName !== value.lastName))) return { nameLocked: true }
        const document = {
          ...stored,
          birthDate,
          photoVerified: review?.status === 'approved',
          status: 'private',
          updatedAt: now,
          createdAt: current.createdAt ?? now,
        }
        transaction.set(profile, document)
        return {
          document,
          previous: current.photoId,
          birthDate,
        }
      }).catch(async error => {
        await discardUnused(photos, profile, stored.photoId)
        throw error
      })
      if (!document) {
        if (photos) await photos.remove(stored.photoId).catch(() => console.warn('Preview photo cleanup required.'))
        return nameLocked ? { nameLocked } : null
      }
      if (!photos) return { ...document, birthDate }
      if (previous && previous !== stored.photoId) {
        await photos.remove(previous).catch(() => console.warn('Preview photo cleanup required.'))
      }
      return { ...value, birthDate, photoVerified: document.photoVerified, status: document.status, updatedAt: document.updatedAt }
    },
  }

  return store
}
