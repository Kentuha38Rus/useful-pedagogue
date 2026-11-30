import React, { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
  fetchCourses,
  createCourse,
  updateCourse,
  deleteCourse,
} from '../../store/slices/adminSlice';
import Card from '../../components/common/Card';
import Button from '../../components/common/Button';
import Input from '../../components/common/Input';

const EMPTY_FORM = { name: '', description: '', price: '' };

const CoursesPage = () => {
  const dispatch = useDispatch();
  const { courses, loading } = useSelector((state) => state.admin);
  const [showForm, setShowForm] = useState(false);
  const [formData, setFormData] = useState(EMPTY_FORM);
  const [editingCourse, setEditingCourse] = useState(null);
  const [editForm, setEditForm] = useState(EMPTY_FORM);

  useEffect(() => {
    dispatch(fetchCourses());
  }, [dispatch]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const payload = {
      name: formData.name.trim(),
      description: formData.description.trim(),
      price: formData.price === '' ? 0 : parseFloat(formData.price),
    };
    await dispatch(createCourse(payload));
    setShowForm(false);
    setFormData(EMPTY_FORM);
  };

  const startEdit = (course) => {
    setShowForm(false);
    setEditingCourse(course);
    setEditForm({
      name: course.name || '',
      description: course.description || '',
      price: course.price ?? '',
    });
  };

  const handleUpdate = async (e) => {
    e.preventDefault();
    if (!editingCourse) return;
    await dispatch(
      updateCourse({
        id: editingCourse.id,
        name: editForm.name.trim(),
        description: editForm.description.trim(),
        price: editForm.price === '' ? 0 : parseFloat(editForm.price),
      })
    );
    setEditingCourse(null);
    setEditForm(EMPTY_FORM);
  };

  const handleDelete = (id) => {
    if (confirm('Удалить курс?')) dispatch(deleteCourse(id));
  };

  return (
    <div>
      <div className="page-head" data-tour="courses-header">
        <h1>Курсы</h1>
        <Button onClick={() => { setShowForm(!showForm); setEditingCourse(null); }}>
          {showForm ? 'Отмена' : '+ Создать курс'}
        </Button>
      </div>

      {showForm && (
        <Card style={{ marginBottom: '20px', padding: '20px' }}>
          <form onSubmit={handleSubmit}>
            <Input
              placeholder="Введите название курса"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              required
            />
            <Input
              placeholder="Краткое описание (до 500 символов)"
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
            />
            <Input
              type="number"
              placeholder="Цена в рублях, например 1500"
              value={formData.price}
              onChange={(e) => setFormData({ ...formData, price: e.target.value })}
            />
            <Button type="submit">Сохранить</Button>
          </form>
        </Card>
      )}

      {editingCourse && (
        <Card style={{ marginBottom: '20px', padding: '20px' }}>
          <h3 style={{ marginTop: 0 }}>Редактировать курс</h3>
          <form onSubmit={handleUpdate}>
            <Input
              placeholder="Название курса"
              value={editForm.name}
              onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
              required
            />
            <Input
              placeholder="Краткое описание"
              value={editForm.description}
              onChange={(e) =>
                setEditForm({ ...editForm, description: e.target.value })
              }
            />
            <Input
              type="number"
              placeholder="Цена в рублях"
              value={editForm.price}
              onChange={(e) =>
                setEditForm({ ...editForm, price: e.target.value })
              }
            />
            <div
              style={{
                fontSize: 13,
                color: '#64748b',
                margin: '8px 0 12px',
                lineHeight: 1.5,
              }}
            >
              Если изменить цену, прошедшие занятия останутся по старой цене,
              а будущие будут считаться по новой. Уже выставленные начисления
              не пересчитываются.
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button type="submit">Сохранить</Button>
              <Button
                variant="secondary"
                onClick={() => setEditingCourse(null)}
              >
                Отмена
              </Button>
            </div>
          </form>
        </Card>
      )}

      {loading ? (
        <div>Загрузка...</div>
      ) : (
        <div data-tour="courses-list" style={{ display: 'grid', gap: '15px' }}>
          {courses.map(course => (
            <Card key={course.id} data-tour="course-card" style={{ padding: '15px' }}>
              <h3>{course.name}</h3>
              <p>{course.description}</p>
              <p>Цена: {course.price} ₽</p>
              <p>Групп: {course.groups?.length || 0}</p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Button variant="secondary" onClick={() => startEdit(course)}>
                  Редактировать
                </Button>
                <Button variant="danger" onClick={() => handleDelete(course.id)}>Удалить</Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};

export default CoursesPage;
